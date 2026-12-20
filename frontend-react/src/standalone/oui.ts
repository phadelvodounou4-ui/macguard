/**
 * Fabricant d'une adresse MAC (version embarquee, sans telechargement).
 *
 * La base complete (~35 000 prefixes IEEE) n'est pas necessaire : un petit
 * repertoire des constructeurs les plus courants suffit pour l'affichage, et
 * les adresses locales/privées sont signalees comme non deductibles.
 */

const VENDORS: Record<string, string> = {
  // Apple
  'A4:83:E7': 'Apple', 'F0:18:98': 'Apple', '3C:22:FB': 'Apple', 'A8:60:B6': 'Apple',
  'F4:5C:89': 'Apple', 'D0:03:4B': 'Apple', 'BC:92:6B': 'Apple', '68:AB:1E': 'Apple',
  'DC:A9:04': 'Apple', '9C:FC:01': 'Apple', '04:0C:CE': 'Apple', '7C:D1:C3': 'Apple',
  // Samsung
  'B4:79:A7': 'Samsung', '5C:0A:5B': 'Samsung', '78:1F:DB': 'Samsung', 'E4:32:CB': 'Samsung',
  '84:38:38': 'Samsung', 'A0:21:95': 'Samsung', 'C0:BD:D1': 'Samsung', '34:14:5F': 'Samsung',
  '38:AA:3C': 'Samsung', '50:01:BB': 'Samsung',
  // Xiaomi / Redmi
  '64:CC:2E': 'Xiaomi', '78:11:DC': 'Xiaomi', 'F8:A4:5F': 'Xiaomi', '28:6C:07': 'Xiaomi',
  '50:8F:4C': 'Xiaomi', '34:CE:00': 'Xiaomi', 'DC:44:27': 'Xiaomi', '0C:1D:AF': 'Xiaomi',
  // Huawei / Honor
  '48:46:FB': 'Huawei', '00:E0:FC': 'Huawei', 'E0:24:7F': 'Huawei', '8C:34:FD': 'Huawei',
  '24:DF:6A': 'Huawei', '5C:7D:5E': 'Huawei', 'F8:01:13': 'Huawei', '3C:CD:5D': 'Huawei',
  // Oppo / Realme / OnePlus / Vivo
  '3C:CD:57': 'Oppo', 'A4:39:B3': 'Oppo', '2C:5B:B8': 'Realme', '64:A2:F9': 'OnePlus',
  '94:65:2D': 'OnePlus', 'D4:6A:6A': 'OnePlus', 'F4:29:81': 'Vivo', '3C:BD:D8': 'Vivo',
  // Constructeurs informatique
  '00:1B:21': 'Intel', '3C:A9:F4': 'Intel', '7C:B2:7D': 'Intel', 'F8:63:3F': 'Intel',
  'B0:7B:25': 'Dell', '00:14:22': 'Dell', 'F8:B1:56': 'Dell', '18:03:73': 'Dell',
  '3C:D9:2B': 'HP', '00:1F:29': 'HP', 'EC:B1:D7': 'HP', 'A0:48:1C': 'HP',
  '54:E1:AD': 'Lenovo', '00:12:FE': 'Lenovo', 'C8:5B:76': 'Lenovo', 'F8:16:54': 'Lenovo',
  '00:17:FA': 'Microsoft', '28:18:78': 'Microsoft', '3C:52:82': 'Asus', '2C:FD:A1': 'Asus',
  '00:1C:BF': 'Acer', 'D0:53:49': 'Acer',
  // Telephones / autres
  '3C:28:6D': 'Google', 'F4:F5:E8': 'Google', '00:1A:11': 'Google', '14:CC:20': 'TP-Link',
  'AC:84:C6': 'TP-Link', '4C:60:DE': 'Netgear', 'B0:39:56': 'Netgear', 'F0:9F:C2': 'Ubiquiti',
  '00:0C:29': 'VMware', '08:00:27': 'VirtualBox', 'B8:27:EB': 'Raspberry Pi', 'DC:A6:32': 'Raspberry Pi',
  '24:0A:C4': 'Espressif', '30:AE:A4': 'Espressif', '7C:9E:BD': 'Espressif',
  'F0:27:65': 'Amazon', '68:54:FD': 'Amazon', '44:65:0D': 'Amazon',
  '40:B0:76': 'Sony', 'F8:D0:AC': 'Sony', '10:68:3F': 'LG', 'C4:36:6C': 'LG',
  'D8:3A:DD': 'Motorola', 'CC:C3:EA': 'Motorola', '1C:1B:B5': 'Nokia', 'F8:5E:42': 'Nokia',
  '00:24:7B': 'Cisco', '00:1A:A1': 'Cisco', 'E4:5F:01': 'Honor', '50:2B:73': 'Tenda',
};

const LOCAL_BIT_MASK = 0x02;
const RANDOM_PREFIXES = new Set(['02', '06', '0A', '12', '3E', '8A', 'AA', 'BE', 'DA', 'EA', 'B6']);

/** Vrai si la MAC est une adresse locale/privee (bit U/L du 1er octet). */
export function isLocallyAdministered(mac: string): boolean {
  const cleaned = String(mac || '').replace(/[^0-9A-Fa-f]/g, '');
  if (cleaned.length < 2) return false;
  const first = parseInt(cleaned.slice(0, 2), 16);
  if (!Number.isFinite(first)) return false;
  return Boolean(first & LOCAL_BIT_MASK);
}

/** Vrai si la MAC ressemble a une adresse privee aleatoire (indicatif). */
export function looksRandomized(mac: string): boolean {
  const cleaned = String(mac || '').replace(/[^0-9A-Fa-f]/g, '').toUpperCase();
  if (cleaned.length !== 12) return false;
  if (!isLocallyAdministered(mac)) return false;
  return RANDOM_PREFIXES.has(cleaned.slice(0, 2));
}

export function lookupVendor(mac: string): string {
  const prefix = String(mac || '').replace(/[^0-9A-Fa-f]/g, '').toUpperCase().slice(0, 6);
  if (prefix.length !== 6) return '';
  const formatted = `${prefix.slice(0, 2)}:${prefix.slice(2, 4)}:${prefix.slice(4, 6)}`;
  return VENDORS[formatted] || '';
}

export function describeVendor(mac: string): string {
  if (isLocallyAdministered(mac)) {
    return 'Adresse locale/privée (fabriquant non déductible)';
  }
  return lookupVendor(mac) || 'Inconnu';
}
