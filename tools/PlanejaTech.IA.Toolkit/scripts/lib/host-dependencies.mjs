import { execFileSyncWithFileFallback as execFileSync } from './process-fallback.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { release } from 'node:os';
import { join } from 'node:path';
import { selectedProviders } from './provider-selection.mjs';
import { inspectResearchRoute } from './domain-research.mjs';
import { MINIMUM_NODE_VERSION, nodeVersionSupported, resolveValidationDotnet, VALIDATION_INVENTORY_LIMITS } from './isolated-validation.mjs';
export { MINIMUM_NODE_VERSION, nodeVersionSupported };

const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
const installInfo = {
  node: {
    windows: { command: 'winget install OpenJS.NodeJS.LTS', source: 'https://nodejs.org/en/download/' },
    other: { command: null, source: 'https://nodejs.org/en/download/' }
  },
  npm: {
    windows: { command: 'Instale Node.js LTS; o instalador inclui npm.', source: 'https://nodejs.org/en/download/' },
    other: { command: null, source: 'https://nodejs.org/en/download/' }
  },
  curl: {
    windows: { command: 'winget install cURL.cURL', source: 'https://curl.se/download.html' },
    other: { command: null, source: 'https://curl.se/download.html' }
  },
  git: {
    windows: { command: 'winget install --id Git.Git -e', source: 'https://git-scm.com/downloads' },
    other: { command: null, source: 'https://git-scm.com/downloads' }
  },
  codex: {
    windows: { command: 'npm install -g @openai/codex@latest', source: 'https://developers.openai.com/codex/cli' },
    other: { command: 'npm install -g @openai/codex@latest', source: 'https://developers.openai.com/codex/cli' }
  },
  claude: {
    windows: { command: 'winget install Anthropic.ClaudeCode', source: 'https://code.claude.com/docs/en/setup' },
    other: { command: 'Siga o instalador oficial para seu sistema operacional.', source: 'https://code.claude.com/docs/en/setup' }
  }
};

function run(command, args = []) {
  try {
    const stdout = execFileSync(command, args, {
      encoding: 'utf8', timeout: 8000, maxBuffer: 64 * 1024,
      windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
      shell: false
    });
    return { available: true, stdout: stdout.trim() };
  } catch (error) {
    return { available: false, error: error.code ?? (error.status !== undefined ? `EXIT_${error.status}` : 'COMMAND_FAILED') };
  }
}

function commandStatus(result) {
  if (result.available) return 'available';
  return result.error === 'ENOENT' ? 'missing' : 'unverified';
}

function windowsCommandStatus(command) {
  const result = run('where.exe', [command]);
  if (result.available) return { status: 'available' };
  if (result.error === 'EXIT_1') return { status: 'missing' };
  return { status: 'unverified', error: result.error };
}

function providerRun(provider, args) {
  if (process.platform !== 'win32') return run(provider, args);
  if (!args.every(arg => arg === 'exec' || /^--[a-z-]+$/.test(arg))) return { available: false, error: 'UNSAFE_ARGUMENT' };
  const located = windowsCommandStatus(provider);
  if (located.status !== 'available') return { available: false, error: located.status === 'missing' ? 'ENOENT' : located.error };
  const commandLine = `${provider} ${args.join(' ')}`;
  return run('cmd.exe', ['/d', '/s', '/c', commandLine]);
}

function installation(id) {
  const entries = installInfo[id];
  return entries?.[process.platform === 'win32' ? 'windows' : 'other'] ?? null;
}

function helpFailure(error) {
  if (error === 'ENOENT') return 'command_missing';
  if (error === 'EPERM' || error === 'EACCES') return 'help_permission_denied';
  if (error === 'ETIMEDOUT') return 'help_timeout';
  if (typeof error === 'string' && /^EXIT_\d+$/.test(error)) return 'help_process_failed';
  return 'help_not_verified';
}

function checkProvider(provider, providerDir, runner) {
  if (provider === 'cursor') return {
    id: provider, status: 'manual_confirmation', cli_probe: 'not_applicable', required: false,
    reason: 'O toolkit usa Cursor pela sessão nativa; não há CLI/revisor automatizado para detectar.'
  };
  const command = provider === 'codex' ? 'codex' : 'claude';
  let profile;
  try { profile = readJson(join(providerDir, `${provider}.json`)); }
  catch { return { id: provider, status: 'unverified', cli_probe: 'profile_invalid', required: false, capability: 'dispatcher de revisão independente', reason: `Perfil de CLI ${provider} ausente ou inválido; as flags requeridas não puderam ser conferidas.` }; }
  if (!Array.isArray(profile?.required_flags) || profile.required_flags.some(flag => typeof flag !== 'string'))
    return { id: provider, status: 'unverified', cli_probe: 'profile_invalid', required: false, capability: 'dispatcher de revisão independente', reason: `Perfil de CLI ${provider} não contém a lista de flags esperada.` };
  const result = runner(command, provider === 'codex' ? ['exec', '--help'] : ['--help']);
  if (!result.available) {
    const status = commandStatus(result);
    const missing = status === 'missing';
    const cliProbe = helpFailure(result.error);
    return {
      id: provider, status: missing ? 'optional_missing' : status, cli_probe: cliProbe, required: false,
      capability: 'dispatcher de revisão independente',
      ...(missing ? { install: installation(provider) } : {}),
      reason: missing ? `CLI ${command} não encontrado; a sessão nativa não foi testada, mas o dispatcher deste provedor não poderá executar revisões.` : `Diagnóstico de ajuda do CLI ${command} não concluído (${cliProbe}); a sessão nativa não foi avaliada.`
    };
  }
  const missingFlags = profile.required_flags.filter(flag => !result.stdout.includes(flag));
  return missingFlags.length
    ? { id: provider, status: 'incompatible', cli_probe: 'flags_missing', required: false, capability: 'dispatcher de revisão independente', missing_flags: missingFlags, reason: `CLI ${command} não oferece as flags requeridas ao dispatcher: ${missingFlags.join(', ')}.`, install: installation(provider) }
    : { id: provider, status: 'available', cli_probe: 'help_passed', required: false, capability: 'dispatcher de revisão independente' };
}

export function inspectHostDependencies({ repo, provider, runner = run, providerRunner = providerRun } = {}) {
  if (typeof repo !== 'string' || !repo) throw new Error('repositório obrigatório para verificar dependências');
  const identity = readJson(join(repo, 'project.json'));
  if (typeof identity.name !== 'string' || !/^[A-Z][A-Za-z0-9]{0,49}$/.test(identity.name)
    || /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(identity.name)) throw new Error('nome inválido no project.json; perfil de provedor não foi lido');
  const selected = provider ?? identity.provider;
  const providers = selectedProviders(selected);
  const packageJson = readJson(join(repo, 'package.json'));
  const nodeFloor = Math.max(Number(packageJson.engines?.node?.match(/\d+/)?.[0] ?? 24),24);
  const nodeVersion = Number(process.versions.node.split('.')[0]);
  const supported=nodeVersionSupported(process.versions.node)&&nodeVersion>=nodeFloor;
  const node = {
    id: 'node', status: supported ? 'available' : 'incompatible', required: true,
    version: process.versions.node, minimum_major: nodeFloor, minimum_version: nodeFloor>24?`${nodeFloor}.0.0`:MINIMUM_NODE_VERSION,
    ...(!supported ? { reason: `Node.js ${process.versions.node} é inferior ao mínimo ${nodeFloor>24?`${nodeFloor}.0.0`:MINIMUM_NODE_VERSION}.`, install: installation('node') } : {})
  };
  let npmResult;
  if (process.platform === 'win32') {
    const located = windowsCommandStatus('npm');
    npmResult = located.status === 'available'
      ? run('cmd.exe', ['/d', '/s', '/c', 'npm --version'])
      : { available: false, error: located.status === 'missing' ? 'ENOENT' : located.error };
  } else npmResult = runner('npm', ['--version']);
  const npmStatus = commandStatus(npmResult);
  const npm = { id: 'npm', status: npmStatus, required: false, purpose: 'atalhos de execução; Node pode iniciar a CLI e a verificação diretamente',
    ...(npmStatus === 'unverified' ? { reason: `Inspeção do npm não concluída (${npmResult.error}).` } : {}),
    ...(npmStatus === 'missing' ? { install: installation('npm') } : {}) };
  if (npmResult.available) npm.version = npmResult.stdout.split(/\s+/)[0];
  const curlResult = runner(process.platform === 'win32' ? 'curl.exe' : 'curl', ['--version']);
  const curlStatus = commandStatus(curlResult);
  const curl = { id: 'curl', status: curlStatus, required: true, purpose: 'consulta HTTPS de referências de domínio',
    ...(curlStatus === 'unverified' ? { reason: `Inspeção do curl não concluída (${curlResult.error}).` } : {}),
    ...(curlStatus === 'missing' ? { install: installation('curl') } : {}) };
  const checks = [node, npm, curl];
  if (existsSync(join(repo, '.git'))) {
    const gitResult = runner(process.platform === 'win32' ? 'git.exe' : 'git', ['--version']);
    const gitStatus = commandStatus(gitResult);
    checks.push({ id: 'git', status: gitStatus, required: true, purpose: 'verificação do remoto antes da adoção',
      ...(gitStatus === 'unverified' ? { reason: `Inspeção do Git não concluída (${gitResult.error}).` } : {}),
      ...(gitStatus === 'missing' ? { install: installation('git') } : {}) });
  }
  const providerDir = join(repo, `tools/${identity.name}.IA.Toolkit/fabrica/providers`);
  const providerChecks = providers.map(name => checkProvider(name, providerDir, providerRunner));
  const requiredMissing = [...checks, ...providerChecks].filter(item => item.required && ['missing', 'incompatible'].includes(item.status));
  const requiredUnverified = [...checks, ...providerChecks].filter(item => item.required && item.status === 'unverified');
  const manual = providerChecks.filter(item => item.status === 'manual_confirmation' || (!item.required && item.status !== 'available'));
  const installableMissing = [...checks, ...providerChecks].filter(item => ['missing', 'incompatible', 'optional_missing'].includes(item.status) && item.install);
  const pluginStatus = {
    status: 'not_required', required: [],
    note: 'O toolkit inclui localmente suas skills, agents e contratos. Plugins externos/MCPs não são requisitos universais; avalie-os durante discovery pelo contexto e instale somente após escopo aprovado e autorização.'
  };
  const status = requiredMissing.length ? 'installation_required' : requiredUnverified.length ? 'verification_required' : manual.length ? 'manual_confirmation' : 'ready';
  return {
    status, provider_selection: selected, checked_at: new Date().toISOString(),
    checks, providers: providerChecks, plugins: pluginStatus,
    research_route: inspectResearchRoute(),
    missing_required: requiredMissing,
    unverified_required: requiredUnverified,
    installation_requests: installableMissing.map(item => ({ dependency: item.id, required: item.required, ...(item.capability ? { capability: item.capability } : {}), reason: item.reason ?? item.purpose ?? item.status, ...item.install })),
    authentication: 'not_checked',
    limitations: ['Ready confirma apenas os pré-requisitos sondados; não confirma CUA, interface gráfica, restauração de dependências, rede ou isolamento. Consulte research_route separadamente.', 'Autenticação e sessão interativa dos provedores não são verificadas automaticamente.', 'Ferramentas indispensáveis do produto são verificadas após a escolha tecnológica contextual e antes da materialização.']
  };
}

export function formatInstallationRequest(report) {
  if (report.status === 'verification_required') {
    return `A verificação do ambiente não conseguiu executar um ou mais comandos necessários; a adoção foi bloqueada sem classificar esses itens como ausentes. Execute novamente dependencies fora do isolamento que impediu os processos. Itens: ${report.unverified_required.map(item => `${item.id} (${item.reason ?? item.error ?? 'não verificado'})`).join(', ')}.`;
  }
  if (!report.missing_required.length) return '';
  const lines = report.missing_required.map(item => {
    const source = item.install?.source ? ` (${item.install.source})` : '';
    const command = item.install?.command ? ` Comando sugerido: ${item.install.command}.` : '';
    return `- ${item.id}: ${item.reason ?? item.purpose ?? item.status}.${command}${source}`;
  });
  return `Pré-requisitos ausentes ou incompatíveis; adoção bloqueada até instalar/atualizar e repetir a verificação:\n${lines.join('\n')}`;
}

export function inspectValidationHost({ repo, provider, runner = run, dependencies = inspectHostDependencies, sdkResolver = resolveValidationDotnet }) {
  const platform = process.platform;
  const node = runner(process.execPath, ['--version']);
  const nodeHelp=node.available&&nodeVersionSupported(node.stdout.trim())?runner(process.execPath,['--help']):null;
  const nodeStatus=!node.available?'blocked':nodeVersionSupported(node.stdout.trim())&&nodeHelp?.available&&nodeHelp.stdout.includes('--test-isolation')?'probe_passed':'blocked';
  const nodeReason=nodeStatus==='probe_passed'?null:!node.available?'host_execution_unavailable':!nodeVersionSupported(node.stdout.trim())?'node_runtime_incompatible':'node_test_isolation_unavailable';
  const sdk=sdkResolver({repo});
  const dotnetCommand=sdk?.executable;
  const sdkResult=dotnetCommand?runner(dotnetCommand,['--version']):{available:false,error:'ENOENT'};
  const sdkVersion=sdkResult.available&&sdkResult.stdout.trim().match(/^\d+\.\d+\.\d+(?:[-+][\w.+-]+)?$/)?.[0];
  const sdkStatus=sdkVersion?'probe_passed':sdkResult.available||sdkResult.error==='ENOENT'?'unverified':'blocked';
  const runtimeResult=sdkResult.available?runner(dotnetCommand,['--list-runtimes']):null;
  const runtimes=runtimeResult?.available?runtimeResult.stdout.split(/\r?\n/).flatMap(line=>{
    const match=line.match(/^([\w.]+) (\d+\.\d+\.\d+(?:[-+][\w.+-]+)?) \[/);
    return match?[{id:match[1],version:match[2]}]:[];
  }):[];
  const dotnetDiagnostics={status: sdkStatus,
      reason_code: sdkStatus==='probe_passed'?null:sdkStatus==='unverified'?'dotnet_sdk_not_observed':'host_execution_unavailable',
      sdk_probe: {status:sdkStatus,...(sdkVersion?{version:sdkVersion}:{})},
      runtime_probe: {status:!runtimeResult?'not_checked':!runtimeResult.available?'blocked':runtimes.length?'probe_passed':'unverified',runtimes},
      restore:'not_checked', network:'not_checked'
  };
  const profiles = [
    { id: 'node-tests-v1', status: nodeStatus, reason_code: nodeReason, minimum_node_version:MINIMUM_NODE_VERSION },
    { id: 'dotnet-offline-v1', ...dotnetDiagnostics,
      next_action:'No executor final, confirme o SDK exigido pelo projeto. Se não for encontrado, configure DOTNET_ROOT com a pasta real absoluta do SDK, sem links. Planeje o restore real com os feeds e o perfil aprovados; a sondagem local não confirma cache, credenciais nem acesso à rede.'
    },
    {id:'dotnet-mstest-offline-v1',...dotnetDiagnostics,package_source:{status:'not_checked'},
      next_action:'Se o SDK não for encontrado, configure DOTNET_ROOT com a pasta real absoluta, sem links. Confira o feed autorizado com dotnet-source-check e vincule sua identificação ao plano. Valide restore e testes reais no executor final; a sondagem não confirma o feed nem o resultado dos testes.'
    }
  ].map(profile => ({ ...profile, execution_mode: 'host_controlled', isolation: 'unverified', inventory_limits:VALIDATION_INVENTORY_LIMITS }));
  const reviewers = dependencies({ repo, provider }).providers.map(({ id, status, cli_probe }) => ({ id, cli_status: status, cli_probe, review_execution: 'unverified' }));
  return {
    schema_version: 1,
    host: { platform, os_release: release(), architecture: process.arch, node_version: process.versions.node },
    profiles,
    native_session: {
      status:'not_checked',cua:'not_checked',desktop_ui:'not_checked',
      next_action:'Confirme uma vez no canal nativo com uma ação visual inofensiva. Se a sessão não responder, registre a mensagem e o ambiente; só repita após reconectar ou mudar de executor. Sem alternativa compatível, peça validação humana com evidência e mantenha o gate até a confirmação exigida.'
    },
    reviewers,
    psec: { status: 'unsupported', reason_code: 'psec_backend_unavailable',
      caller_token: 'not_probed', required_apis: 'not_probed', elevation: 'not_probed', disk_quota: 'not_enforced' },
    next_action: 'Vincule ao plano o perfil e revisores compatíveis com o host. Repita a sondagem no executor final e valide o candidato antes de enviar pareceres. Se o nível exigido não estiver disponível, mantenha o gate bloqueado até mudar de executor ou aprovar um novo plano com riscos residuais explícitos.'
  };
}
