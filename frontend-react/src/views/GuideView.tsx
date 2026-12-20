import React, { useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  BookOpen,
  Shield,
  Wifi,
  Clock,
  Settings,
  CheckCircle2,
  AlertTriangle,
  Lock,
} from 'lucide-react';
import type { ViewId } from '../types';
import { Button, Card } from '../components/ui';
import type { ViewProps } from './OverviewViews';

interface GuideStep {
  num: string;
  title: string;
  desc: string;
  actionLabel: string;
  target: ViewId;
}

interface GuideModuleGroup {
  group: string;
  Icon: React.ComponentType<{ className?: string }>;
  items: Array<{ id: ViewId; name: string; summary: string }>;
}

interface FaqItem {
  question: string;
  answer: string;
}

const QUICK_STEPS: GuideStep[] = [
  {
    num: '01',
    title: 'Vérifier la connexion à la box',
    desc: 'Assurez-vous que la session avec votre box Celtis est ouverte et que les réseaux 2,4 GHz et 5 GHz sont bien détectés.',
    actionLabel: 'Voir les infos routeur',
    target: 'routeur',
  },
  {
    num: '02',
    title: 'Activer le filtrage MAC',
    desc: 'Utilisez le mode « Liste blanche » pour que seuls les appareils que vous validez explicitement puissent rejoindre le Wi-Fi.',
    actionLabel: 'Ouvrir le filtrage MAC',
    target: 'filtrage',
  },
  {
    num: '03',
    title: 'Ajouter ou détecter un appareil',
    desc: 'Ajoutez une adresse MAC manuellement, ou ouvrez temporairement le Wi-Fi pour approuver un nouvel équipement en un clic.',
    actionLabel: 'Connecter un appareil',
    target: 'decouverte',
  },
  {
    num: '04',
    title: 'Maîtriser la durée d’accès',
    desc: 'Fixez une coupure à date précise ou activez un forfait de 24 h de connexion réelle valable sur une fenêtre de 48 h.',
    actionLabel: 'Gérer les programmations',
    target: 'programmations',
  },
];

const MODULE_GROUPS: GuideModuleGroup[] = [
  {
    group: 'Appareils Wi-Fi',
    Icon: Wifi,
    items: [
      {
        id: 'connectes',
        name: 'Appareils connectés',
        summary: 'Affiche en direct les équipements actuellement actifs sur le Wi-Fi et leur volume échangé.',
      },
      {
        id: 'autorises',
        name: 'Appareils autorisés',
        summary: 'Regroupe la liste blanche, les accès expirés et les équipements bloqués ou retirés.',
      },
      {
        id: 'decouverte',
        name: 'Connecter un appareil',
        summary: 'Ouvre le Wi-Fi pendant un délai choisi afin de repérer puis valider ou refuser les nouveaux venus.',
      },
      {
        id: 'programmations',
        name: 'Programmations',
        summary: 'Permet d’attribuer une date de fin d’accès ou un forfait 24 h / 48 h et de suivre le temps restant.',
      },
    ],
  },
  {
    group: 'Sécurité & réseau',
    Icon: Shield,
    items: [
      {
        id: 'filtrage',
        name: 'Filtrage MAC',
        summary: 'Active ou suspend la protection, bascule entre liste blanche/noire et contrôle la capacité de chaque bande.',
      },
      {
        id: 'surveillance',
        name: 'Surveillance',
        summary: 'Suit l’état de la session box, la capture locale, les alertes de consommation élevée et le trafic par appareil.',
      },
      {
        id: 'historique',
        name: 'Historique',
        summary: 'Conserve le journal chronologique filtrable de toutes les autorisations, refus, blocages et expirations.',
      },
      {
        id: 'routeur',
        name: 'Infos routeur',
        summary: 'Présente l’état brut de la box Celtis et la liste exacte des réseaux Wi-Fi (SSID) exposés.',
      },
    ],
  },
  {
    group: 'Système',
    Icon: Settings,
    items: [
      {
        id: 'parametres',
        name: 'Paramètres',
        summary: 'Centralise la limite d’appareils, le seuil d’alerte en Mo, la session routeur et le thème clair/sombre.',
      },
      {
        id: 'securite',
        name: 'Utilisateurs & sécurité',
        summary: 'Résume la protection du poste local et permet de consulter temporairement les identifiants ou fermer la session.',
      },
      {
        id: 'diagnostic',
        name: 'Diagnostic',
        summary: 'Signale les anomalies éventuelles et permet de copier un rapport technique complet en un clic.',
      },
    ],
  },
];

const GLOSSARY: Array<{ term: string; text: string; Icon: React.ComponentType<{ className?: string }> }> = [
  {
    term: 'Liste blanche (recommandé)',
    text: 'Seuls les appareils présents dans votre liste peuvent se connecter, même si quelqu’un connaît le mot de passe Wi-Fi.',
    Icon: CheckCircle2,
  },
  {
    term: 'Fin d’accès fixe',
    text: 'Coupe automatiquement l’accès d’un appareil à la date et à l’heure choisies, qu’il soit connecté ou non.',
    Icon: Clock,
  },
  {
    term: 'Forfait 24 h / 48 h',
    text: 'Offre 24 h de temps réellement connecté, utilisables sur une période maximale de 48 h à compter de l’activation.',
    Icon: Clock,
  },
  {
    term: 'Adresse MAC privée aléatoire',
    text: 'Certains téléphones iOS ou Android changent d’adresse MAC par défaut. Désactivez l’adresse privée pour ce Wi-Fi afin d’éviter les doublons.',
    Icon: AlertTriangle,
  },
  {
    term: 'Bloqué vs retiré',
    text: '« Retirer » enlève un appareil de la liste blanche ; « Bloquer » le marque explicitement comme indésirable. Les deux restent réautoriser.',
    Icon: Lock,
  },
  {
    term: 'Seuil d’alerte de consommation',
    text: 'Déclenche uniquement un avertissement visuel lorsqu’un appareil dépasse un volume élevé en Mo, sans couper sa connexion.',
    Icon: Shield,
  },
];

const FAQS: FaqItem[] = [
  {
    question: 'Que se passe-t-il si je quitte la page pendant le mode découverte ?',
    answer:
      'Le compte à rebours continue en arrière-plan et le filtrage MAC est rétabli automatiquement à zéro. Vous pouvez aussi refermer manuellement le Wi-Fi à tout moment depuis le bandeau d’alerte en haut.',
  },
  {
    question: 'Pourquoi un appareil déjà autorisé apparaît-il comme « nouveau » ?',
    answer:
      'La plupart des smartphones modernes activent par défaut une « adresse Wi-Fi privée ». Sur le téléphone, ouvrez les réglages du réseau Wi-Fi et choisissez l’adresse matérielle de l’appareil pour garder une identité stable.',
  },
  {
    question: 'Comment réautoriser un appareil bloqué, expiré ou retiré ?',
    answer:
      'Rendez-vous dans « Appareils autorisés », sélectionnez l’onglet « Expirés » ou « Bloqués », puis cliquez sur « Réautoriser » à droite de la ligne concernée.',
  },
  {
    question: 'Que faire si la box Celtis est affichée « Hors ligne » ?',
    answer:
      'Cliquez sur « Reconnecter » dans le bandeau d’alerte en haut ou dans « Paramètres ». Évitez d’ouvrir en même temps l’interface d’administration de la box sur un autre appareil, car elle ne tolère qu’une session active.',
  },
  {
    question: 'Où trouver les options de thème et de déconnexion ?',
    answer:
      'Les réglages globaux de l’application (état de la box, choix Clair / Sombre / Auto et bouton Quitter) sont regroupés dans le même bloc en bas de la barre latérale gauche.',
  },
];

export function GuideView({ navigate, openAdd }: ViewProps) {
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  return (
    <div className="space-y-6">
      {/* Bannière d'introduction 3D */}
      <section className="mg-card overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-center gap-4">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 text-[13px] font-semibold text-[var(--mg-accent)]">
              <BookOpen className="w-4 h-4 shrink-0" />
              <span>Explication et mode d’emploi</span>
            </div>
            <h2 className="mg-display text-[26px] sm:text-[30px]">
              Comment fonctionne MacGuard
            </h2>
            <p className="text-[14.5px] leading-[1.6] text-[var(--mg-ink-secondary)] max-w-xl">
              MacGuard protège votre réseau Wi-Fi Celtis en gérant une liste blanche d’adresses MAC. Suivez les étapes ci-dessous pour prendre en main chaque outil rapidement.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <Button variant="primary" size="md" onClick={() => navigate('decouverte')}>
              <Wifi className="w-4 h-4" />
              <span>Connecter un appareil</span>
            </Button>
            <Button variant="secondary" size="md" onClick={openAdd}>
              <span>Ajouter manuellement</span>
              <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        </div>
        <div className="relative lg:col-span-5 min-h-[190px] lg:min-h-[240px] bg-[var(--mg-surface-subtle)] overflow-hidden">
          <img
            src="/src/assets/images/hero_router_3d_1797724086972.jpg"
            alt="Routeur Wi-Fi blanc et aluminium brossé protégé par un bouclier en verre indigo"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover object-center mg-studio-img"
          />
          <div
            aria-hidden="true"
            className="hidden lg:block absolute inset-y-0 left-0 w-14 bg-gradient-to-r from-[var(--mg-surface)] to-transparent"
          />
        </div>
      </section>

      {/* Parcours de démarrage en 4 étapes */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="mg-heading-md">Prise en main en 4 étapes</h3>
          <span className="text-[13px] font-medium text-[var(--mg-ink-secondary)]">
            Ordre recommandé
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {QUICK_STEPS.map((step) => (
            <article key={step.num} className="mg-card-3d p-5 flex flex-col justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex items-baseline gap-2.5">
                  <span className="mg-mono text-[13px] font-bold text-[var(--mg-accent)]">
                    {step.num}
                  </span>
                  <h4 className="mg-heading-md">{step.title}</h4>
                </div>
                <p className="mg-body-secondary">{step.desc}</p>
              </div>
              <div>
                <button
                  type="button"
                  onClick={() => navigate(step.target)}
                  className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--mg-accent)] hover:underline cursor-pointer"
                >
                  <span>{step.actionLabel}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Carte des sections et outils */}
      <Card
        title="Rôle de chaque rubrique"
        subtitle="Les outils sont regroupés exactement comme dans le menu latéral"
      >
        <div className="space-y-6">
          {MODULE_GROUPS.map((section, idx) => {
            const IconComp = section.Icon;
            return (
              <div
                key={section.group}
                className={idx > 0 ? 'pt-6 border-t border-[var(--mg-border)]' : ''}
              >
                <div className="flex items-center gap-2 mb-3">
                  <IconComp className="w-4 h-4 text-[var(--mg-accent)] shrink-0" />
                  <h4 className="mg-heading-sm">{section.group}</h4>
                </div>
                <div className="divide-y divide-[var(--mg-border)]">
                  {section.items.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-0"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-[14px] font-semibold text-[var(--mg-ink)]">
                          {item.name}
                        </div>
                        <p className="mg-body-secondary mt-0.5">{item.summary}</p>
                      </div>
                      <Button variant="ghost" size="sm" onClick={() => navigate(item.id)}>
                        <span>Ouvrir</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {/* Lexique + Questions fréquentes */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
        <Card
          title="Comprendre les termes et options"
          subtitle="Définitions simples des mécanismes clés"
        >
          <ul className="divide-y divide-[var(--mg-border)]">
            {GLOSSARY.map((entry) => {
              const IconComp = entry.Icon;
              return (
                <li key={entry.term} className="py-3.5 first:pt-0 last:pb-0 flex items-start gap-3">
                  <span className="inline-flex items-center justify-center w-8 h-8 rounded-[var(--radius-control)] bg-[var(--mg-surface-subtle)] text-[var(--mg-accent)] shrink-0 mt-0.5">
                    <IconComp className="w-4 h-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[14px] font-semibold text-[var(--mg-ink)]">
                      {entry.term}
                    </div>
                    <p className="mg-body-secondary mt-0.5">{entry.text}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>

        <Card
          title="Questions fréquentes"
          subtitle="Réponses rapides aux situations courantes"
        >
          <div className="divide-y divide-[var(--mg-border)]">
            {FAQS.map((faq, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={faq.question} className="py-3.5 first:pt-0 last:pb-0">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="flex items-center justify-between gap-3 w-full text-left cursor-pointer group"
                  >
                    <span className="text-[14px] font-semibold text-[var(--mg-ink)] group-hover:text-[var(--mg-accent)] transition-colors">
                      {faq.question}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-[var(--mg-ink-secondary)] shrink-0 transition-transform duration-150 ${
                        isOpen ? 'rotate-180 text-[var(--mg-accent)]' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <p className="mg-body-secondary mt-2 pr-6">{faq.answer}</p>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      </div>
    </div>
  );
}
