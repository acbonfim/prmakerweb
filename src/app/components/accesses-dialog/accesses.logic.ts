/**
 * 0109 — "Meus acessos": regras da tela (sem Angular, testáveis). As senhas nunca passam por aqui de volta: o executor
 * desta máquina só diz se há senha (`hasPassword`); a senha digitada vai direto para ele e o campo é limpo em seguida.
 */

/** Propósito do canal local (token curto da API) e rota `/local/credentials/*` do executor. */
export const CREDENTIALS_PURPOSE = 'credentials';

export const DB_TERMINAL_COMMAND = 'bash ~/.claude/skills/.prmake/prmake-skills.sh db-credentials';
export const ENV_TERMINAL_COMMAND = 'bash ~/.claude/skills/.prmake/prmake-skills.sh env-credentials set <ambiente> <usuario>';

export interface LocalFileInfo {
  file: string;
  exists: boolean;
  valid: boolean;
  error?: string | null;
  mode?: string | null;
  restricted?: boolean | null;
}

export interface DatabaseAccess {
  alias: string;
  hosts: string[];
  user: string | null;
  hasPassword: boolean;
}

export interface EnvironmentAccess {
  env: string;
  url: string | null;
  user: string | null;
  hasPassword: boolean;
  savedAt: string | null;
}

/** `GET /local/credentials/list` — sem senha. */
export interface AccessesList {
  machine: string | null;
  databases: LocalFileInfo & { items: DatabaseAccess[] };
  environments: LocalFileInfo & { items: EnvironmentAccess[] };
  tools: { databaseTest: boolean; environmentTest: boolean };
}

export type TestResult = 'ok' | 'auth' | 'network' | 'down' | 'missing' | 'unavailable' | 'error';

/** `POST /local/credentials/{databases|environments}/test`. */
export interface AccessTest {
  ok: boolean;
  result: TestResult;
  message: string;
  detail?: string | null;
}

/** `GET Skills/accesses` — o que a configuração do PRMake conhece (sem segredo). */
export interface KnownEnvironment {
  key: string;
  label: string;
  url: string;
  user: string | null;
  readOnly: boolean;
  kind: string | null;
}

export interface KnownDatabase {
  alias: string;
  label: string;
  hosts: string[];
  source: string;
}

export interface KnownAccesses {
  environments: KnownEnvironment[];
  databases: KnownDatabase[];
  plantAdminPattern: string;
}

export const EMPTY_KNOWN: KnownAccesses = { environments: [], databases: [], plantAdminPattern: 'admin{plant}@solvacelabs.com' };

/** Como mostrar o resultado do teste. */
export function testTone(result: TestResult): 'ok' | 'warn' | 'bad' {
  switch (result) {
    case 'ok': return 'ok';
    case 'auth':
    case 'missing':
    case 'error': return 'bad';
    default: return 'warn';
  }
}

export function testTitle(result: TestResult): string {
  switch (result) {
    case 'ok': return 'Acesso ok';
    case 'auth': return 'Senha recusada';
    case 'network': return 'Sem rede / VPN';
    case 'down': return 'Fora do ar';
    case 'missing': return 'Senha não encontrada';
    case 'unavailable': return 'Teste indisponível nesta máquina';
    default: return 'Falhou';
  }
}

/** Hosts digitados ("a, b" ou um por linha) → lista limpa. */
export function parseHosts(text: string): string[] {
  return (text ?? '').split(/[,\n;]/).map(h => h.trim()).filter(h => h.length > 0);
}

/** Chave do ambiente pela URL, como o terminal: https://qa.solvacelabs.com/ → qa. */
export function keyFromUrl(url: string): string | null {
  try {
    const host = new URL(url.trim()).hostname;
    return host ? host.split('.')[0].toLowerCase() : null;
  } catch {
    return null;
  }
}

export function isHttpUrl(url: string): boolean {
  try {
    const u = new URL((url ?? '').trim());
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export function hostOf(url: string | null): string {
  if (!url) return '';
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

/** Ambiente conhecido pela chave ou pelo host da URL. */
export function knownEnvironment(known: KnownEnvironment[], env: string, url: string | null): KnownEnvironment | null {
  const host = hostOf(url).toLowerCase();
  return known.find(k => k.key.toLowerCase() === env.toLowerCase())
    ?? (host ? known.find(k => hostOf(k.url).toLowerCase() === host) : undefined)
    ?? null;
}

/** Usuários sugeridos para o ambiente: o da configuração e o padrão do admin da planta (para a pessoa completar a sigla). */
export function suggestedUsers(env: KnownEnvironment | null, plantAdminPattern: string): string[] {
  const out: string[] = [];
  if (env?.user) out.push(env.user);
  if (plantAdminPattern.includes('{plant}')) out.push(plantAdminPattern.replace('{plant}', '<sigla>'));
  return out;
}

export interface DatabaseDraft {
  originalAlias: string | null;
  alias: string;
  hosts: string;
  user: string;
  password: string;
}

export interface EnvironmentDraft {
  originalEnv: string | null;
  originalUser: string | null;
  env: string;
  url: string;
  user: string;
  password: string;
}

/** O que falta para salvar (null = pode salvar). Senha só é obrigatória num acesso novo. */
export function databaseDraftError(d: DatabaseDraft): string | null {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(d.alias.trim())) return 'Informe o nome curto (alias), ex.: prod, prod3.';
  if (parseHosts(d.hosts).length === 0) return 'Informe o host.';
  if (!d.user.trim()) return 'Informe o usuário.';
  if (!d.originalAlias && !d.password) return 'Informe a senha.';
  return null;
}

export function environmentDraftError(d: EnvironmentDraft): string | null {
  if (!isHttpUrl(d.url)) return 'Informe a URL do ambiente (ex.: https://qa.solvacelabs.com/).';
  const env = d.env.trim() || keyFromUrl(d.url) || '';
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(env)) return 'Ambiente inválido.';
  if (!d.user.trim() || /\s/.test(d.user.trim())) return 'Informe o usuário (e-mail).';
  if (d.user.includes('<sigla>')) return 'Troque <sigla> pela sigla da planta.';
  if (!d.originalEnv && !d.password) return 'Informe a senha.';
  return null;
}

/** Corpo do salvar — sem a chave `password` quando o campo ficou vazio (o executor mantém a atual). */
export function databasePayload(d: DatabaseDraft): Record<string, unknown> {
  const body: Record<string, unknown> = { alias: d.alias.trim(), hosts: parseHosts(d.hosts), user: d.user.trim() };
  if (d.originalAlias) body['originalAlias'] = d.originalAlias;
  if (d.password) body['password'] = d.password;
  return body;
}

export function environmentPayload(d: EnvironmentDraft): Record<string, unknown> {
  const body: Record<string, unknown> = {
    env: d.env.trim() || keyFromUrl(d.url),
    url: d.url.trim(),
    user: d.user.trim().toLowerCase(),
  };
  if (d.originalEnv) body['originalEnv'] = d.originalEnv;
  if (d.originalUser) body['originalUser'] = d.originalUser;
  if (d.password) body['password'] = d.password;
  return body;
}

/** Aviso de permissão do arquivo (só onde há modo Unix). */
export function permissionWarning(info: LocalFileInfo | null | undefined): string | null {
  if (!info?.exists || !info.mode || info.restricted !== false) return null;
  return `O arquivo está com permissão ${info.mode} (outras contas da máquina podem ler). Salvar qualquer acesso aqui corrige para 600 — ou rode chmod 600 ${info.file}.`;
}
