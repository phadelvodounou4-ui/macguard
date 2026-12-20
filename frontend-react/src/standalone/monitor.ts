/**
 * Surveillance en arriere-plan du mode autonome (portage de macguard/monitor.py).
 *
 * A chaque cycle (toutes les 15 s environ, tant que l'application est ouverte) :
 *   - enregistre les nouveaux appareils detectes (statut « en attente ») ;
 *   - met a jour la derniere connexion des appareils autorises ;
 *   - accumule le temps de connexion des forfaits ;
 *   - applique les fins d'acces arrivees a echeance ;
 *   - referme la fenetre de « mode decouverte » quand elle expire ;
 *   - rafraichit les compteurs de trafic et l'alerte de consommation elevee.
 */

import {
  ACTION_DETECTED,
  STATUS_ALLOWED,
  STATUS_PENDING,
  isoUtcSeconds,
} from './localDb.ts';
import { describeVendor } from './oui.ts';
import type { DeviceTraffic, LanDevice, WhitelistEntry } from './parsing.ts';
import type { Candidate, MacGuardService } from './service.ts';

export class Monitor {
  readonly service: MacGuardService;
  readonly interval: number;
  lastError = '';
  lastRun = 0;
  traffic: Record<string, DeviceTraffic> = {};
  private trafficErrorLogged = false;

  constructor(service: MacGuardService, interval = 15) {
    this.service = service;
    this.interval = interval;
  }

  /** Execute un cycle de synchronisation complet. */
  async tick(): Promise<void> {
    this.lastRun = Date.now() / 1000;
    const service = this.service;
    const db = service.db;

    // 0. Surveillance suspendue : on ne touche plus au routeur.
    if (!service.monitoringEnabled) return;

    // 1. Fenetre de decouverte arrivee a son terme : on releve d'abord les
    //    appareils encore visibles, pendant que le filtrage est ouvert.
    const closingDiscovery =
      service.discoveryActive && service.discoveryRemaining() <= 0;
    if (closingDiscovery) {
      await this.detectNew();
      await service.stopDiscovery();
    }

    // 2. Liste blanche du routeur, lue une seule fois par cycle.
    const entries = await service.getWhitelist();
    // 2b. Appareils connectes au routeur (une seule lecture par cycle).
    const lanDevices = await service.getRouterDevices();

    // 3. Synchronise les appareils autorises (etat de connexion).
    const connectedKeys = await this.syncAuthorized(entries, lanDevices);

    // 3b. Forfaits : accumule le temps passe connecte (pause si deconnecte).
    try {
      service.accumulateUsage(connectedKeys);
    } catch (err) {
      console.warn('Accumulation du temps de connexion impossible :', err);
    }

    // 4. Coupe les acces arrives a leur date/heure de fin.
    try {
      await service.applyExpirations({ entries });
    } catch (err) {
      console.warn("Application des fins d'accès impossible :", err);
    }

    // 5. Detecte les nouveaux appareils connus du routeur.
    if (!closingDiscovery) await this.detectNew(entries, lanDevices);

    // 6. Rafraichit les compteurs de trafic par appareil (best effort).
    await this.syncTraffic();
    void db;
  }

  private async syncTraffic(): Promise<void> {
    const service = this.service;
    const db = service.db;
    try {
      const traffic = await service.getTrafficStats();
      this.traffic = traffic;
      // Alerte partage de connexion / consommation elevee (deltas).
      service.updateTraffic(traffic);
      // Sauvegarde de l'historique de trafic en base.
      const nowIso = isoUtcSeconds(new Date());
      let lanByMac = new Map<string, string>();
      try {
        const lan = await service.client.getLanDevices();
        const map = new Map<string, string>();
        for (const device of lan) map.set(device.mac, device.ssid);
        lanByMac = map;
      } catch {
        // table LAN indisponible : historique sans SSID
      }
      for (const [mac, dev] of Object.entries(traffic)) {
        db.upsertTrafficHistory(
          mac,
          lanByMac.get(mac) || '',
          nowIso,
          dev.rx_bytes,
          dev.tx_bytes,
          dev.total_bytes,
        );
      }
      this.trafficErrorLogged = false;
    } catch (err) {
      // Le trafic est optionnel : on ne journalise qu'une fois.
      if (!this.trafficErrorLogged) {
        console.warn('Impossible de lire les compteurs de trafic :', err);
        this.trafficErrorLogged = true;
      }
    }
  }

  private async syncAuthorized(
    entries?: WhitelistEntry[],
    lanDevices?: LanDevice[],
  ): Promise<Set<string>> {
    const service = this.service;
    const db = service.db;
    const whitelist = entries ?? (await service.getWhitelist());
    const devices = new Map<string, { isOnline: boolean }>();
    for (const device of lanDevices ?? (await service.getRouterDevices())) {
      if (!devices.has(device.mac)) devices.set(device.mac, device);
    }
    const connectedKeys = new Set<string>();
    for (const entry of whitelist) {
      const device = devices.get(entry.mac);
      const connected = Boolean(device && device.isOnline);
      if (connected) connectedKeys.add(`${entry.mac}|${entry.ssid}`);
      db.upsertDevice(entry.mac, entry.ssid, {
        name: entry.device_name,
        vendor: describeVendor(entry.mac),
        status: STATUS_ALLOWED,
        source: 'routeur',
        router_domain: entry.domain,
        connected,
      });
    }
    return connectedKeys;
  }

  private async detectNew(
    entries?: WhitelistEntry[],
    lanDevices?: LanDevice[],
  ): Promise<void> {
    const service = this.service;
    const db = service.db;
    for (const candidate of await service.pendingDevices({ entries, lanDevices })) {
      const known = db.getDevice(candidate.mac, candidate.ssid);
      if (known && (known.status === STATUS_ALLOWED || known.status === STATUS_PENDING)) {
        // Deja connu : on ne cree pas d'evenement en double.
        if (known.status === STATUS_PENDING) {
          db.upsertDevice(candidate.mac, candidate.ssid, {
            name: candidate.name || known.name,
            vendor: candidate.vendor,
            status: STATUS_PENDING,
            source: candidate.source,
          });
        }
        continue;
      }
      db.upsertDevice(candidate.mac, candidate.ssid, {
        name: candidate.name,
        vendor: candidate.vendor,
        status: STATUS_PENDING,
        source: candidate.source,
      });
      db.logEvent(ACTION_DETECTED, {
        mac: candidate.mac,
        ssid: candidate.ssid,
        name: candidate.name,
        detail:
          `${candidate.vendor} — détecté via ${candidate.source}` +
          (candidate.authorized_bands.length > 0
            ? ` (déjà autorisé sur ${candidate.authorized_bands.join(', ')})`
            : ''),
      });
    }
  }
}

export type { Candidate };
