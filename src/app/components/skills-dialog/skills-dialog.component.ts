import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../services/auth.service';
import { AccessKeysService } from '../../services/access-keys.service';
import { SetupGuideService } from '../setup-guide/setup-guide.service';
import { DatePipe } from '@angular/common';
import { GlobalService } from '../../services/global.service';
import { saveBlob } from '../../services/execution-plan.service';
import { claudeMcpCommands } from '../claude-connect-banner/claude-connect.logic';

type InstallOs = 'unix' | 'windows';

interface SkillInfo {
  name: string;
  description: string;
  version: string;
  fileCount: number;
  size: number;
}

/**
 * "Skills do Claude" (feature 0024): as skills do PRMake (analisar-bug, gerar-prmake, …) instaladas com um
 * comando e atualizadas sozinhas a cada sessão do Claude Code. A fonte fica no repositório da API e cada
 * deploy publica a versão nova — sem plugin/marketplace. Cada sistema tem o seu comando (0035): macOS/Linux no
 * terminal (install.sh) e Windows no PowerShell (install.ps1, que usa o Git Bash do Claude Code); os dois instalam
 * as dependências que faltarem (jq, unzip, Python).
 */
@Component({
  selector: 'app-skills-dialog',
  standalone: true,
  imports: [DatePipe, MatButtonModule, MatButtonToggleModule, MatDialogModule, MatIconModule, MatProgressSpinnerModule, MatTooltipModule],
  template: `
    <div class="sk">
      <div class="sk__header">
        <mat-icon class="sk__lead">smart_toy</mat-icon>
        <div class="sk__titles">
          <span class="sk__title">Skills do Claude Code</span>
          <span class="sk__sub">Instale uma vez; elas se atualizam sozinhas a cada sessão do Claude Code.</span>
        </div>
        <button mat-icon-button (click)="close()" aria-label="Fechar"><mat-icon>close</mat-icon></button>
      </div>

      <div class="sk__body">
        <!-- 0132: o caminho de todo mundo é Primeiros passos (uma linha no Terminal + Permitir; o executor prepara o resto). -->
        <section class="sk__easy">
          <mat-icon class="sk__easy-icon">rocket_launch</mat-icon>
          <div class="sk__easy-body">
            <div class="sk__step-title">O jeito fácil: Primeiros passos</div>
            <p>Uma linha no Terminal, um <strong>Permitir</strong> no navegador e o executor instala o Claude Code, as skills e o resto
              sozinho — você acompanha pela tela. Sem chave para copiar.</p>
          </div>
          <button mat-flat-button color="primary" (click)="openSetup()"><mat-icon>rocket_launch</mat-icon>Abrir Primeiros passos</button>
        </section>
        <div class="sk__manual-title">Instalação manual (avançado)</div>
        <section class="sk__step">
          <span class="sk__num">1</span>
          <div class="sk__step-body">
            <div class="sk__step-title">Gere a chave da instalação</div>
            <p>O comando leva uma chave pessoal só com a permissão "Skills e executor". Ela tem validade e pode ser
              revogada a qualquer momento em <strong>Minhas chaves</strong>.</p>
            @if (apiKey()) {
              <span class="sk__ok"><mat-icon>check_circle</mat-icon> Chave gerada — já está no comando abaixo.
                @if (keyExpiresAt()) { Vale até {{ keyExpiresAt() | date:'dd/MM/yyyy' }}. }</span>
            } @else {
              <button mat-stroked-button (click)="generate()" [disabled]="generating()">
                @if (generating()) { <mat-spinner diameter="16"></mat-spinner> } @else { <mat-icon>vpn_key</mat-icon> }
                Gerar a chave e montar o comando
              </button>
            }
            @if (error()) { <p class="sk__error">{{ error() }}</p> }
          </div>
        </section>

        <section class="sk__step">
          <span class="sk__num">2</span>
          <div class="sk__step-body">
            <div class="sk__step-title">Escolha o sistema e rode o comando</div>
            <mat-button-toggle-group class="sk__os" [value]="os()" (change)="os.set($event.value)" hideSingleSelectionIndicator>
              <mat-button-toggle value="unix"><mat-icon>laptop_mac</mat-icon> macOS / Linux</mat-button-toggle>
              <mat-button-toggle value="windows"><mat-icon>desktop_windows</mat-icon> Windows</mat-button-toggle>
            </mat-button-toggle-group>
            <p class="sk__where">{{ os() === 'windows' ? 'No PowerShell (não precisa ser administrador):' : 'No terminal:' }}</p>
            <div class="sk__cmd">
              <code>{{ reveal() ? command() : maskedCommand() }}</code>
              <div class="sk__cmd-actions">
                @if (apiKey()) {
                  <button mat-icon-button (click)="reveal.set(!reveal())" [matTooltip]="reveal() ? 'Ocultar a chave' : 'Mostrar a chave'">
                    <mat-icon>{{ reveal() ? 'visibility_off' : 'visibility' }}</mat-icon>
                  </button>
                }
                <button mat-icon-button (click)="copy()" [disabled]="!apiKey()" matTooltip="Copiar o comando">
                  <mat-icon>content_copy</mat-icon>
                </button>
              </div>
            </div>
            <p class="sk__note">
              <strong>Um comando só:</strong> também instala o que faltar do <strong>Claude Code</strong> (instalador oficial) e do
              <strong>GitHub CLI</strong> (<code>gh</code>), instala e liga o <strong>executor</strong> (o PRMake roda a análise pela tela;
              para pular, acrescente <code>PRMAKE_AGENT=0</code>) e, se o GitHub do PRMake estiver vazio, pergunta se pode conectá-lo pelo
              GitHub desta máquina. Quem já tem tudo configurado não tem nada refeito. Os repositórios o executor clona sozinho quando precisar.
            </p>
            @if (os() === 'windows') {
              <p class="sk__note">
                Instala pelo <code>winget</code> o que faltar: <strong>Git for Windows</strong> (o Git Bash é o terminal que o
                Claude Code usa no Windows), <strong>jq</strong> e <strong>Python 3</strong>; <code>unzip</code> e <code>rsync</code>
                não são necessários. As skills ficam em <code>%USERPROFILE%\\.claude\\skills</code>, o token em
                <code>%USERPROFILE%\\.claude\\prmake-token.txt</code> e um hook de início de sessão atualiza tudo sozinho.
                Ao terminar, feche e abra o Claude Code.
              </p>
              <p class="sk__note">Prefere instalar antes? <code>winget install -e --id Git.Git</code> ·
                <code>winget install -e --id jqlang.jq</code> · <code>winget install -e --id Python.Python.3.12</code> ·
                <code>winget install -e --id GitHub.cli</code>.
                Já está no Git Bash? Use o comando de macOS/Linux. Claude Code dentro do WSL: use o de Linux.</p>
            } @else {
              <p class="sk__note">
                Instala o que faltar — <code>jq</code>, <code>unzip</code>, <code>python3</code> (+ <code>venv</code>) — pelo
                Homebrew no macOS ou pelo apt/dnf/yum/pacman/zypper/apk no Linux (o <code>sudo</code> pode pedir a senha;
                sem sudo, o jq é baixado para <code>~/.local/bin</code>). Instala em <code>~/.claude/skills</code>, salva o token
                em <code>~/.claude/prmake-token.txt</code> e coloca um hook de início de sessão em
                <code>~/.claude/settings.json</code> que atualiza as skills automaticamente (sem rede, não faz nada).
              </p>
              <p class="sk__note">Prefere instalar antes? macOS: <code>brew install jq python</code> · Debian/Ubuntu:
                <code>sudo apt-get install -y curl jq unzip python3 python3-venv</code> · Fedora:
                <code>sudo dnf install -y jq unzip python3</code>.</p>
            }
          </div>
        </section>

        <section class="sk__step">
          <span class="sk__num">3</span>
          <div class="sk__step-body">
            <div class="sk__step-title">Pronto — use no Claude Code</div>
            <p>Ex.: <code>/analisar-bug 74517</code>. Status e atualização manual{{ os() === 'windows' ? ' (no Git Bash)' : '' }}:
              <code>bash ~/.claude/skills/.prmake/prmake-skills.sh status</code></p>
          </div>
        </section>

        <section class="sk__step">
          <span class="sk__num"><mat-icon class="sk__num-icon">link</mat-icon></span>
          <div class="sk__step-body">
            <div class="sk__step-title">Claude Code sem o executor</div>
            <p>Com o executor ligado nesta máquina não precisa disto: o PRMake mostra um aviso <strong>Autorizar</strong> e você só
              clica em <strong>Permitir</strong>. Sem o executor, ligue o Claude Code ao PRMake com estes dois comandos — o segundo abre
              o navegador para você clicar em <strong>Permitir</strong>:</p>
            @for (c of claudeCommands; track c) {
              <div class="sk__cmd sk__cmd--small">
                <code>{{ c }}</code>
                <div class="sk__cmd-actions">
                  <button mat-icon-button (click)="copyText(c)" matTooltip="Copiar"><mat-icon>content_copy</mat-icon></button>
                </div>
              </div>
            }
          </div>
        </section>

        <section class="sk__step">
          <span class="sk__num sk__num--warn">4</span>
          <div class="sk__step-body">
            <div class="sk__step-title">Acesso de leitura aos bancos dos clientes</div>
            <div class="sk__alert">
              <mat-icon>database_off</mat-icon>
              <span><strong>Sem isto o Claude não acessa o banco do cliente.</strong> A análise de um card que depende de dados
                (usuário, cadastro, status, configuração) fica parada em <strong>"Aguardando você"</strong> no plano até você liberar —
                ela não é concluída sem o banco.</span>
            </div>

            <p><strong>a) Permissão no Claude Code</strong> — o instalador já libera as consultas somente leitura
              (<code>sql-query.sh</code>, <code>cognito-query.sh</code>). Para conferir ou liberar de novo{{ os() === 'windows' ? ' (no Git Bash)' : '' }}:</p>
            <div class="sk__cmd sk__cmd--small">
              <code>bash ~/.claude/skills/.prmake/prmake-skills.sh doctor</code>
              <div class="sk__cmd-actions">
                <button mat-icon-button (click)="copyText('bash ~/.claude/skills/.prmake/prmake-skills.sh doctor')" matTooltip="Copiar"><mat-icon>content_copy</mat-icon></button>
              </div>
            </div>
            <div class="sk__cmd sk__cmd--small">
              <code>bash ~/.claude/skills/.prmake/prmake-skills.sh permissions</code>
              <div class="sk__cmd-actions">
                <button mat-icon-button (click)="copyText('bash ~/.claude/skills/.prmake/prmake-skills.sh permissions')" matTooltip="Copiar"><mat-icon>content_copy</mat-icon></button>
              </div>
            </div>
            <p class="sk__note">Autorizar a leitura numa pergunta do PRMake <strong>não</strong> libera o comando no Claude Code — quem libera é essa regra.</p>

            <p><strong>b) Credenciais dos bancos</strong> — pela tela, no menu do perfil → <strong>Meus acessos</strong> (com o executor ligado nesta
              máquina: a senha vai direto para ele, fica só na sua máquina e dá para testar), ou rode <strong>no seu terminal</strong> (não no chat do Claude). O comando pergunta o
              servidor, o usuário e a senha (a senha não aparece na tela), grava só na sua máquina em
              <code>~/.claude/sqlserver-credentials.json</code> com acesso só seu e testa a conexão:</p>
            <div class="sk__cmd sk__cmd--small">
              <code>bash ~/.claude/skills/.prmake/prmake-skills.sh db-credentials</code>
              <div class="sk__cmd-actions">
                <button mat-icon-button (click)="copyText('bash ~/.claude/skills/.prmake/prmake-skills.sh db-credentials')" matTooltip="Copiar"><mat-icon>content_copy</mat-icon></button>
              </div>
            </div>
            <ul class="sk__rules">
              <li><mat-icon>verified_user</mat-icon><span>Peça as credenciais pelo canal oficial (gestor/infra, cofre de senhas) — de preferência um
                usuário <strong>somente leitura</strong>.</span></li>
              <li><mat-icon>block</mat-icon><span><strong>Nunca</strong> cole senha no chat do Claude, em comentário do PRMake, no Teams ou em arquivo
                do git. Se colou, troque a senha.</span></li>
              <li><mat-icon>lock</mat-icon><span>O arquivo não sai da sua máquina: as skills leem dele, nunca imprimem a senha e só fazem consultas de
                leitura (SELECT, sempre com ROLLBACK).</span></li>
              <li><mat-icon>vpn_lock</mat-icon><span>Os servidores só respondem com a <strong>VPN</strong> conectada.</span></li>
            </ul>
            <p class="sk__note">Ver o que está configurado (sem senhas): <code>bash ~/.claude/skills/.prmake/prmake-skills.sh db-credentials list</code></p>
          </div>
        </section>

        <div class="sk__list-title">Publicadas agora</div>
        @if (loading()) {
          <div class="sk__state"><mat-spinner diameter="22"></mat-spinner></div>
        } @else if (loadError()) {
          <div class="sk__state sk__error">Não foi possível carregar as skills.</div>
        } @else {
          @for (s of skills(); track s.name) {
            <div class="sk__skill">
              <mat-icon class="sk__skill-icon">extension</mat-icon>
              <div class="sk__skill-body">
                <div class="sk__skill-name">{{ s.name }} <span class="sk__ver">v{{ s.version }}</span></div>
                <div class="sk__skill-desc" [title]="s.description">{{ s.description }}</div>
              </div>
              <button mat-icon-button (click)="download(s)" [disabled]="downloading() === s.name" matTooltip="Baixar o pacote (.zip)">
                <mat-icon>download</mat-icon>
              </button>
            </div>
          }
        }
      </div>
    </div>
  `,
  styles: [`
    .sk { display: flex; flex-direction: column; max-height: 88vh; color: var(--mat-sys-on-surface); }
    .sk__easy { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 12px 14px; border-radius: 12px;
      background: rgba(142,108,240,.1); border: 1px solid rgba(196,167,255,.28); }
    .sk__easy-icon { color: var(--mat-sys-primary); flex: none; }
    .sk__easy-body { flex: 1 1 260px; min-width: 0; }
    .sk__easy-body p { margin: 4px 0 0; font-size: 12.5px; line-height: 1.5; opacity: .85; }
    .sk__manual-title { margin: 6px 0 -2px; font-size: 11.5px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; opacity: .55; }
    .sk__header { display: flex; align-items: center; gap: 10px; padding: 14px 10px 14px 20px; background: var(--surface-2, var(--lt-323232, #323232));
      border-bottom: 1px solid rgb(var(--ink-rgb) / .06); }
    .sk__lead { color: var(--mat-sys-primary); }
    .sk__titles { flex: 1; display: flex; flex-direction: column; }
    .sk__title { font-weight: 600; font-size: 16px; }
    .sk__sub { font-size: 12px; color: color-mix(in srgb, var(--mat-sys-on-surface) 60%, transparent); }
    .sk__body { overflow-y: auto; padding: 16px 20px 20px; }
    .sk__step { display: flex; gap: 12px; margin-bottom: 16px; }
    .sk__num-icon { font-size: 15px; width: 15px; height: 15px; }
    .sk__num { flex: none; width: 24px; height: 24px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center;
      font-size: 12px; font-weight: 700; background: var(--mat-sys-primary); color: var(--mat-sys-on-primary); }
    .sk__step-body { flex: 1; min-width: 0; }
    .sk__step-title { font-weight: 600; font-size: 13.5px; margin-bottom: 4px; }
    .sk__step-body p { margin: 0 0 8px; font-size: 12.5px; color: color-mix(in srgb, var(--mat-sys-on-surface) 72%, transparent); }
    .sk__ok { display: inline-flex; align-items: center; gap: 4px; font-size: 12.5px; color: var(--lt-3fb950, #3fb950); }
    .sk__ok .mat-icon { font-size: 17px; width: 17px; height: 17px; }
    .sk__cmd { display: flex; align-items: flex-start; gap: 6px; padding: 10px 6px 10px 12px; border-radius: 8px; background: rgb(var(--shade-rgb, 0 0 0) / calc(.35 * var(--shade-k, 1)));
      border: 1px solid rgb(var(--ink-rgb) / .08); }
    .sk__cmd code { flex: 1; min-width: 0; font-family: 'JetBrains Mono', 'Courier New', monospace; font-size: 12px; line-height: 1.5;
      word-break: break-all; white-space: pre-wrap; color: var(--lt-c9d1d9, #c9d1d9); }
    .sk__cmd-actions { display: flex; flex: none; }
    .sk__note { margin-top: 8px !important; font-size: 11.5px !important; }
    .sk__os { margin: 2px 0 8px; font-size: 12.5px; }
    .sk__os .mat-icon { font-size: 17px; width: 17px; height: 17px; vertical-align: -3px; margin-right: 4px; }
    .sk__where { margin: 0 0 6px !important; }
    code { font-family: 'Courier New', monospace; font-size: 11.5px; color: var(--lt-c9d1d9, #c9d1d9); background: rgb(var(--ink-rgb) / .06); padding: 0 4px; border-radius: 4px; }
    .sk__list-title { margin: 8px 0 6px; font-size: 11px; font-weight: 600; letter-spacing: .05em; text-transform: uppercase;
      color: color-mix(in srgb, var(--mat-sys-on-surface) 50%, transparent); }
    .sk__skill { display: flex; align-items: center; gap: 10px; padding: 8px 6px 8px 10px; border-radius: 8px; }
    .sk__skill:hover { background: rgb(var(--ink-rgb) / .03); }
    .sk__skill-icon { color: var(--mat-sys-primary); flex: none; }
    .sk__skill-body { flex: 1; min-width: 0; }
    .sk__skill-name { font-weight: 600; font-size: 13px; }
    .sk__ver { font-weight: 400; font-size: 11px; color: color-mix(in srgb, var(--mat-sys-on-surface) 50%, transparent);
      font-family: 'Courier New', monospace; }
    .sk__skill-desc { font-size: 12px; color: color-mix(in srgb, var(--mat-sys-on-surface) 62%, transparent);
      overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
    .sk__state { display: flex; justify-content: center; padding: 16px; }
    .sk__num--warn { background: var(--lt-d29922, #d29922); color: var(--lt-1b1300, #1b1300); }
    .sk__alert { display: flex; gap: 8px; align-items: flex-start; margin: 4px 0 10px; padding: 8px 10px; border-radius: 8px; font-size: 12.5px;
      border: 1px solid color-mix(in srgb, var(--lt-d29922, #d29922) 50%, transparent); background: color-mix(in srgb, var(--lt-d29922, #d29922) 10%, transparent); }
    .sk__alert .mat-icon { color: var(--lt-d29922, #d29922); flex: none; font-size: 20px; width: 20px; height: 20px; }
    .sk__cmd--small { padding: 4px 4px 4px 12px; align-items: center; margin-bottom: 6px; }
    .sk__rules { margin: 6px 0 8px; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 4px; }
    .sk__rules li { display: flex; gap: 6px; align-items: flex-start; font-size: 12px;
      color: color-mix(in srgb, var(--mat-sys-on-surface) 78%, transparent); }
    .sk__rules .mat-icon { flex: none; font-size: 15px; width: 15px; height: 15px; margin-top: 1px; color: var(--mat-sys-primary); }
    .sk__error { color: var(--mat-sys-error, var(--lt-f2b8b5, #f2b8b5)); }
  `]
})
export class SkillsDialogComponent implements OnInit {
  /** 0131: ligar o Claude Code ao PRMake pelo navegador (Permitir) sem o executor. */
  readonly claudeCommands = claudeMcpCommands(environment.apiUrl);
  private http = inject(HttpClient);
  private authService = inject(AuthService);
  private accessKeys = inject(AccessKeysService);
  private globalService = inject(GlobalService);
  private dialogRef = inject(MatDialogRef<SkillsDialogComponent>);
  private setupGuide = inject(SetupGuideService);

  private readonly apiUrl = `${environment.apiUrl}Skills`;

  readonly skills = signal<SkillInfo[]>([]);
  readonly loading = signal(true);
  readonly loadError = signal(false);
  readonly apiKey = signal<string | null>(null);
  /** 0130: validade da chave do comando (vem do servidor ao criar). */
  readonly keyExpiresAt = signal<string | null>(null);
  readonly generating = signal(false);
  readonly error = signal<string | null>(null);
  readonly reveal = signal(false);
  readonly downloading = signal<string | null>(null);
  readonly os = signal<InstallOs>(/win/i.test(navigator.userAgent) ? 'windows' : 'unix');

  readonly command = computed(() => {
    const key = this.apiKey() ?? '<sua-api-key>';
    if (this.os() === 'windows')
      return `$env:PRMAKE_TOKEN='${key}'; irm -Headers @{'x-api-key'=$env:PRMAKE_TOKEN} ${this.apiUrl}/install.ps1 | iex`;
    return `curl -fsSL -H "x-api-key: ${key}" ${this.apiUrl}/install.sh | PRMAKE_TOKEN=${key} bash`;
  });

  readonly maskedCommand = computed(() => {
    const key = this.apiKey();
    if (!key) return this.command();
    const masked = `${key.slice(0, 10)}…${key.slice(-4)}`;
    return this.command().split(key).join(masked);
  });

  ngOnInit(): void {
    this.http.get<{ toolVersion: string; skills: SkillInfo[] }>(this.apiUrl).subscribe({
      next: (res) => { this.skills.set(res?.skills ?? []); this.loading.set(false); },
      error: () => { this.loading.set(false); this.loadError.set(true); }
    });
  }

  /**
   * 0130: chave `personal` com a permissão "Skills e executor" e a validade padrão, criada em Minhas chaves. Auth ainda
   * sem a 0130 (404 nas rotas novas): cai na chave de antes.
   */
  generate(): void {
    if (this.generating()) return;
    this.generating.set(true);
    this.error.set(null);
    const fail = (err: any) => {
      this.generating.set(false);
      this.error.set(err?.error?.message || err?.error?.Message || 'Não foi possível gerar a chave. Tente novamente.');
    };
    this.accessKeys.options().subscribe({
      next: (opts) => {
        const name = `Instalação em ${new Date().toLocaleDateString('pt-BR')}`;
        this.accessKeys.create({ name, scopes: ['skills'], days: opts?.defaultDays || 30 }).subscribe({
          next: (created) => {
            this.generating.set(false);
            if (!created?.token) { this.error.set('Não foi possível gerar a chave. Tente novamente.'); return; }
            this.apiKey.set(created.token);
            this.keyExpiresAt.set(created.key?.expiresAt ?? null);
          },
          error: fail,
        });
      },
      error: (err) => err?.status === 404 ? this.generateLegacy() : fail(err),
    });
  }

  /** Antes da auth com a 0130 no ar. */
  private generateLegacy(): void {
    this.authService.generateApiKey().subscribe({
      next: (res: any) => {
        this.generating.set(false);
        const data = res?.object ?? res?.Object ?? {};
        const key = data.apiKey ?? data.ApiKey;
        if (!key) { this.error.set('Não foi possível gerar a API Key. Tente novamente.'); return; }
        this.apiKey.set(key);
      },
      error: (err) => {
        this.generating.set(false);
        this.error.set(err?.error?.message || err?.error?.Message || 'Não foi possível gerar a API Key. Tente novamente.');
      }
    });
  }

  copy(): void {
    if (this.apiKey()) this.globalService.copyToClipBoard(this.command());
  }

  /** Comandos da etapa 4 (0037) — não dependem da API Key. */
  copyText(text: string): void {
    this.globalService.copyToClipBoard(text);
  }

  download(skill: SkillInfo): void {
    this.downloading.set(skill.name);
    this.http.get(`${this.apiUrl}/${encodeURIComponent(skill.name)}/package`, { responseType: 'blob' }).subscribe({
      next: (blob) => { this.downloading.set(null); saveBlob(blob, `${skill.name}-${skill.version}.zip`); },
      error: () => this.downloading.set(null)
    });
  }

  /** 0132: Primeiros passos na etapa do executor. */
  openSetup(): void {
    this.dialogRef.close();
    void this.setupGuide.open('executor');
  }

  close(): void {
    this.dialogRef.close();
  }
}
