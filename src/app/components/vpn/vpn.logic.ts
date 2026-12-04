/**
 * 0121: VPN pela barra do topo — contrato de `GET Vpn` e o que a tela mostra para cada estado (sem Angular, testável).
 * Os valores de estado/por onde são os do servidor (`WorkerVpnState`/`WorkerVpnVia`).
 */
export type VpnState = 'unknown' | 'disconnected' | 'connecting' | 'needs_code' | 'connected' | 'error';
export type VpnVia = 'prmake' | 'openvpn-connect' | 'system';

export interface VpnStatus {
  configured: boolean;
  state: VpnState;
  via?: VpnVia | null;
  viaName?: string | null;
  profile?: string | null;
  message?: string | null;
  connectedSince?: string | null;
  reportedAt?: string | null;
}

export interface VpnWorker {
  workerId: string;
  name: string;
  os?: string | null;
  online: boolean;
  agentVersion?: string | null;
  supported: boolean;
  vpn: VpnStatus;
  pending?: { action: 'connect' | 'disconnect'; requestedAt: string; claimed: boolean } | null;
}

/** Cor do círculo: verde conectada, vermelho desconectada, âmbar fazendo/pedindo o código, cinza sem como saber. */
export type VpnTone = 'on' | 'off' | 'busy' | 'idle';

export const VPN_CHANGED_EVENT = 'vpnChanged';
/** Propósito do canal local (executor desta máquina) para "Preparar esta máquina". */
export const VPN_LOCAL_PURPOSE = 'vpn';

export interface VpnLocalProfile { id: string; name: string; username?: string | null; needsPassword: boolean; }
export interface VpnSetupJob { running: boolean; step?: string; ok?: boolean; error?: string | null; }
export interface VpnLocalInfo {
  workerId?: string | null;
  configured: boolean;
  profile?: string | null;
  username?: string | null;
  engineInstalled: boolean;
  profiles: VpnLocalProfile[];
  job?: VpnSetupJob;
}
export const SETUP_COMMAND = 'prmake-agent vpn setup';

/** A máquina mostrada: a escolhida (se ainda existe) ou a primeira (o servidor já ordena: online, preparada, recente). */
export function pickWorker(workers: VpnWorker[], chosen: string | null): VpnWorker | null {
  return workers.find((w) => w.workerId === chosen) ?? workers[0] ?? null;
}

/** Conectada vale mesmo com o executor recém-desligado? Não: sem executor online, o estado é desconhecido. */
export function tone(w: VpnWorker | null): VpnTone {
  if (!w || !w.online || !w.supported) return 'idle';
  if (w.pending) return 'busy';
  switch (w.vpn.state) {
    case 'connected': return 'on';
    case 'connecting':
    case 'needs_code': return 'busy';
    case 'unknown': return 'idle';
    default: return 'off'; // desconectada é vermelho, preparada ou não (o painel explica o preparo)
  }
}

/** Frase curta do estado (dica do botão e topo do painel). */
export function headline(w: VpnWorker | null): string {
  if (!w) return 'VPN';
  if (!w.online) return 'VPN: executor desligado';
  if (!w.supported) return 'VPN: executor se atualizando';
  if (w.pending?.action === 'connect') return 'VPN conectando…';
  if (w.pending?.action === 'disconnect') return 'VPN desligando…';
  switch (w.vpn.state) {
    case 'connected': return `VPN conectada${viaLabel(w.vpn)}`;
    case 'connecting': return 'VPN conectando…';
    case 'needs_code': return 'VPN pedindo o código do autenticador';
    case 'error': return 'VPN com erro';
    case 'unknown': return 'VPN: aguardando o executor';
    default: return w.vpn.configured ? 'VPN desconectada' : 'VPN não preparada nesta máquina';
  }
}

export function viaLabel(v: VpnStatus): string {
  switch (v.via) {
    case 'prmake': return ' pelo PRMake';
    case 'openvpn-connect': return ' pelo OpenVPN Connect';
    case 'system': return v.viaName ? ` (${v.viaName})` : ' pela VPN do sistema';
    default: return '';
  }
}

/** Pode mandar o código agora (motor preparado, executor ligado, nada em andamento, não conectada). */
export function canConnect(w: VpnWorker | null): boolean {
  return !!w && w.online && w.supported && w.vpn.configured && !w.pending
    && (w.vpn.state === 'disconnected' || w.vpn.state === 'needs_code' || w.vpn.state === 'error');
}

/** Só a VPN que o PRMake ligou é desligada por aqui. */
export function canDisconnect(w: VpnWorker | null): boolean {
  return !!w && w.online && w.supported && !w.pending && w.vpn.state === 'connected' && w.vpn.via === 'prmake';
}

/** Precisa do passo de preparo (uma vez, no computador). */
export function needsSetup(w: VpnWorker | null): boolean {
  return !!w && w.online && w.supported && !w.vpn.configured && w.vpn.state !== 'connected' && w.vpn.state !== 'unknown';
}

/** "123 456" → "123456"; null quando não são 6 a 8 dígitos. */
export function cleanCode(raw: string): string | null {
  const digits = (raw ?? '').replace(/[\s-]/g, '');
  return /^\d{6,8}$/.test(digits) ? digits : null;
}

/** "desde 14:32" (hoje) ou "desde 03/12 14:32". */
export function sinceLabel(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const hm = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const sameDay = d.toDateString() === now.toDateString();
  return sameDay ? `desde ${hm}` : `desde ${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${hm}`;
}
