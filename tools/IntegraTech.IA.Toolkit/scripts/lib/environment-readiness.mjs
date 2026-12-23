import {MINIMUM_NODE_VERSION,nodeVersionSupported} from './host-dependencies.mjs';
import {onboarding} from './project-adoption.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { runProcess } from './providers.mjs';
import { selectedProviders } from './provider-selection.mjs';

const readJson = path => {
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return undefined; }
};
const validSegment = value => typeof value === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(value);
const skillPaths = {
  codex: name => `.agents/skills/${name}/SKILL.md`,
  claude: name => `.claude/skills/${name}/SKILL.md`,
  cursor: name => `.cursor/skills/${name}/SKILL.md`
};
const agentPaths = {
  codex: name => `.codex/agents/${name}.toml`,
  claude: name => `.claude/agents/${name}.md`,
  cursor: name => `.cursor/agents/${name}.md`
};

export async function diagnoseLocalSetup({ repo, provider, nodeVersion = process.version, runner = runProcess } = {}) {
  const root = resolve(repo ?? process.cwd());
  const validVersion=/^v?\d+\.\d+\.\d+(?:[-+][\w.+-]+)?$/.test(String(nodeVersion));
  const runtime = {
    status: validVersion ? nodeVersionSupported(nodeVersion) ? 'ready' : 'unsupported' : 'unknown',
    version: String(nodeVersion), minimum: MINIMUM_NODE_VERSION
  };
  const curlResult = await runner({ command: 'curl', args: ['--version'], timeoutMs: 5000 });
  const curlOutput = curlResult.code === 0 && !curlResult.timedOut && !curlResult.overflow ? curlResult.stdout : '';
  const curlStatus = curlOutput ? 'available' : curlResult.error === 'ENOENT' ? 'missing' : 'unverified';
  const tools = { curl: curlStatus === 'available'
    ? { status: 'available', version: curlOutput.match(/curl\s+([\d][\w.-]*)/i)?.[1] ?? null }
    : { status: curlStatus, ...(curlResult.error ? { reason_code: curlResult.error } : {}) } };

  const identity = readJson(join(root, 'project.json'));
  const projectName = typeof identity?.name === 'string' && /^[A-Za-z][A-Za-z0-9]{0,49}$/.test(identity.name) ? identity.name : null;
  const projectSlug = typeof identity?.slug === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(identity.slug) ? identity.slug : projectName?.toLowerCase();
  let providerSelection=provider??identity?.provider;
  let providerSource=provider!==undefined?'explicit':'manifest', intentInvalid=false;
  if(provider===undefined&&identity?.is_model===true){
    try{
      const intent=onboarding({repo:root});
      if(intent.status==='prepared_for_discovery'){providerSelection=intent.provider;providerSource='adoption_intent';}
    }catch{intentInvalid=true;providerSelection=null;providerSource='adoption_intent';}
  }
  const toolkit = projectName ? join(root, 'tools', `${projectName}.IA.Toolkit`) : null;
  const factory = toolkit && join(toolkit, 'fabrica');
  const catalog = factory && readJson(join(factory, 'team/catalog.yaml'));
  const template = factory && readJson(join(factory, 'project-template.json'));
  const catalogEntries = Array.isArray(catalog?.specialists) ? catalog.specialists : [];
  const roles = catalogEntries.filter(role => validSegment(role?.name) && validSegment(role?.skill));
  let selected = [];
  try { selected = selectedProviders(providerSelection); } catch { /* Report invalid or missing setup below. */ }
  const coreSkills = new Set(roles.map(role => role.skill));
  for (const path of Array.isArray(template?.files) ? template.files : []) {
    const match = typeof path === 'string' && path.match(/\/fabrica\/skills\/([^/]+)\/SKILL\.md$/);
    if (match && validSegment(match[1])) coreSkills.add(match[1]);
  }
  const missingCoreSkills = [...coreSkills].filter(skill => !existsSync(join(factory ?? '', 'skills', skill, 'SKILL.md'))).sort();
  const missingSkills = [];
  const missingAgents = [];
  const missingEntrypoints = [];
  if (selected.length && factory && roles.length) {
    for (const provider of selected) {
      for (const skill of [...coreSkills].sort()) if (!existsSync(join(root, skillPaths[provider](skill)))) missingSkills.push({ provider, skill, path: skillPaths[provider](skill) });
      for (const role of roles) if (!existsSync(join(root, agentPaths[provider](role.name)))) missingAgents.push({ provider, agent: role.name, path: agentPaths[provider](role.name) });
      const entrypoints = provider === 'codex' ? ['AGENTS.md']
        : provider === 'claude' ? ['CLAUDE.md']
          : ['AGENTS.md', `.cursor/rules/${projectSlug}.mdc`];
      for (const path of entrypoints) if (!existsSync(join(root, path))) missingEntrypoints.push({ provider, path });
    }
  }

  const configurationErrors = [];
  if (!projectName) configurationErrors.push('project.json ausente ou nome de fábrica inválido.');
  if(intentInvalid)configurationErrors.push('A intenção de adoção existente não pôde ser conferida. Preserve o registro e reconcilie antes de continuar.');
  else if (!selected.length) configurationErrors.push('Provedor ausente ou inválido na configuração selecionada.');
  if (!roles.length) configurationErrors.push('Catálogo de agentes ausente ou inválido.');
  if (roles.length !== catalogEntries.length) configurationErrors.push('Catálogo contém identificador inválido de agente ou skill.');
  const adapterStatus = configurationErrors.length || missingCoreSkills.length ? 'unknown'
    : missingSkills.length || missingAgents.length || missingEntrypoints.length ? 'degraded' : 'ready';
  const adapters = { status: adapterStatus, provider_selection: providerSelection ?? null, provider_selection_source:providerSource,
    providers: selected, missing_core_skills: missingCoreSkills,
    missing_skills: missingSkills, missing_agents: missingAgents,
    missing_entrypoints: missingEntrypoints, errors: configurationErrors };
  const instructions = [];
  if (runtime.status === 'unsupported' || runtime.status === 'unknown') instructions.push(`Use a etapa zero para preparar Node.js ${MINIMUM_NODE_VERSION} ou superior com autorização e repita o diagnóstico: https://nodejs.org/`);
  if (tools.curl.status === 'missing') instructions.push('A etapa zero prepara curl após autorização, usando fonte oficial (https://curl.se/download.html); pesquisa externa fica bloqueada até a nova checagem.');
  if (tools.curl.status === 'unverified') instructions.push('A inspeção do curl não pôde ser concluída; não presuma que está ausente. Repita o diagnóstico em um ambiente que permita executar o comando.');
  if (missingCoreSkills.length) instructions.push(`Skill(s) do núcleo ausente(s): ${missingCoreSkills.join(', ')}. Use repair-core com fonte íntegra da mesma versão, faça prévia e repare após autorização antes das tarefas que dependam dessa especialização.`);
  if (missingSkills.length || missingAgents.length || missingEntrypoints.length) instructions.push(`Revise e simule a recuperação com: npm run toolkit -- install --provider ${providerSelection} --dry-run. Resolva qualquer conflito antes de executar sem --dry-run; personalizações são preservadas.`);
  if (configurationErrors.length) instructions.push('Confira project.json, o catálogo e a integridade da pasta tools/<Nome>.IA.Toolkit.');
  const status = runtime.status === 'ready' && adapterStatus === 'ready' && tools.curl.status === 'available' ? 'ready' : 'degraded';
  return {
    status,
    runtime,
    tools,
    network:'not_checked',
    adapters,
    recovery: {
      preview_command: missingSkills.length || missingAgents.length || missingEntrypoints.length
        ? `npm run toolkit -- install --provider ${providerSelection} --dry-run` : null,
      install_command: missingSkills.length || missingAgents.length || missingEntrypoints.length
        ? `npm run toolkit -- install --provider ${providerSelection}` : null,
      instructions,
      native_entry: 'docs/inicio/preparar-ambiente.md'
    },
    fallback: {
      missing_agent: 'O CTO pode executar diretamente com a skill canônica disponível.',
      missing_adapter_skill: 'Leia a skill correspondente em tools/<Nome>.IA.Toolkit/fabrica/skills e prossiga na sessão nativa.',
      missing_core_skill: 'Use a skill de governança disponível no toolkit local e os registros/contexto do projeto; continue trabalho independente e sinalize a limitação da especialização.',
      independent_work: ['discovery', 'manutenção que não dependa de pesquisa externa', 'tarefas não relacionadas à especialização ausente'],
      research_external: tools.curl.status === 'available' && runtime.status === 'ready' ? 'not_checked' : 'blocked_until_prerequisite'
    },
    blocking_capabilities: [
      ...(runtime.status === 'ready' ? [] : ['execução do toolkit neste runtime']),
      ...(tools.curl.status === 'available' ? [] : ['pesquisa externa']),
      ...(missingCoreSkills.length ? [`tarefas dependentes de skills do núcleo ausentes: ${missingCoreSkills.join(', ')}`] : [])
    ]
  };
}
