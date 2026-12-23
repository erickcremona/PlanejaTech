import { existsSync, readFileSync, readdirSync, mkdirSync, writeFileSync, lstatSync } from 'node:fs';
import { resolve, join, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { selectedProviders } from './provider-selection.mjs';
import { catalog } from './governance.mjs';
import { assertNoLinks, contained } from './paths.mjs';

export const toolkitRoot = fileURLToPath(new URL('../../', import.meta.url));
export const repoRoot = resolve(toolkitRoot, '../..');
const digest = text => createHash('sha256').update(text).digest('hex');
const normalizeLineEndings = text => text.replace(/\r\n/g, '\n');
const projectIdentity = root => JSON.parse(readFileSync(join(root, 'project.json'), 'utf8'));
const safeIdentity = root => {
  const identity = projectIdentity(root);
  if (typeof identity.name !== 'string' || !/^[A-Z][A-Za-z0-9]{0,49}$/.test(identity.name)
    || /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(identity.name)) throw new Error('nome de fábrica inválido em project.json');
  return identity;
};
const toolkitPrefix = root => `tools/${safeIdentity(root).name}.IA.Toolkit/`;
const manifestPath = root => {
  const identity = existsSync(join(root, 'project.json')) ? safeIdentity(root) : safeIdentity(repoRoot);
  const slug = identity.slug ?? identity.name.toLowerCase();
  if (typeof slug !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(slug)) throw new Error('slug inválido em project.json');
  return `.${slug}-toolkit.json`;
};
function tree(path, output, repoPrefix) {
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const full = join(path, entry.name);
    assertNoLinks(full);
    if (entry.isDirectory()) tree(full, output, `${repoPrefix}${entry.name}/`);
    else if (entry.isFile()) output.set(`${repoPrefix}${entry.name}`, readFileSync(full, 'utf8'));
  }
}
export function providerFiles(provider, roles, skills, { productName } = {}) {
  const selected = selectedProviders(provider);
  const codex = selected.includes('codex'), claude = selected.includes('claude'), cursor = selected.includes('cursor');
  const files = new Map();
  const toolkitName = productName ?? 'IntegraTech';
  const toolkitPath = `tools/${toolkitName}.IA.Toolkit`;
  const toolkitSlug = productName?.toLowerCase() ?? 'integratech';
  const readiness = `\nNo início do uso, execute a etapa zero conforme docs/inicio/preparar-ambiente.md, inclusive quando Node.js estiver ausente. Use os launchers nativos do toolkit em ${toolkitPath}/scripts/bootstrap.ps1 (Windows) ou bootstrap.sh (Linux/macOS). Primeiro diagnostique; peça autorização específica para instalar cada ferramenta obrigatória, explique que a adoção não segue sem ela e execute a instalação autorizada pelo agente. Depois revalide e execute doctor --quick. Não exija comandos do usuário. O diagnóstico é orientativo: não encerre discovery ou tarefas independentes por skill/agente ausente. Se faltar o adaptador, leia a skill correspondente em ${toolkitPath}/fabrica/skills; se faltar o agente, o CTO executa diretamente usando catálogo, contexto e skill. Informe a limitação. Se faltar o próprio núcleo, use repair-core via etapa zero, com prévia e fonte da mesma versão conferida por hash; nunca copie main sobre produto adotado. Para recuperar adaptadores, mostre recovery.preview_command e, se não houver conflito de personalização, execute recovery.install_command; valide o arquivo depois. Não declare skill restaurada sem conferir o arquivo.\n`;
  const uxRule = 'Premissa permanente de Product Design/UX: classifique o impacto de toda demanda de produto; avalie impacto direto e indireto; use o gate UX proporcional; registre achados com evidência, severidade, prioridade, dono, aceite e testes; e exija reauditoria antes de considerar resolvido. Impacto desconhecido, evidência/revisão necessária ou dependência indisponível bloqueia, não aprova. Não aplique interface a produto sem interação. Consulte `fabrica/ui/experience-quality.md`; não crie agente duplicado nem declare execução do plugin Product Design sem observá-la.';
  const coreInstructions = productName ? `# ${productName} — produto em desenvolvimento\n\nContinue o produto existente. Pedidos de imagem/animação seguem docs/inicio/design-grafico.md e graphic-designer sem exigir nome técnico do usuário. Leia project.json, SOLUTION_CONTEXT.md, references/business-context.json e references/project-state.json; aplique ${toolkitPath}/fabrica/governance.md. Avalie arquitetura por contexto conforme docs/inicio/arquitetura-contextual.md. Consulte o especialista registrado antes de desenhar, revalide plano/aceites antes de implementar e use references/README.md na retomada. Não repetir onboarding, renomeação ou adoção. Atualize a documentação deste produto com suas decisões e evolução. Regras do provedor não ampliam autorização.` : `# IntegraTech — entrada CTO\n\nLeia project.json e aplique \`tools/IntegraTech.IA.Toolkit/fabrica/governance.md\`. Para pedidos de imagem/animação, reconheça a intenção pela conversa e siga docs/inicio/design-grafico.md: carregue a skill e coordene graphic-designer sem exigir nome de agente/skill ou onboarding. Se o pedido é manter um sistema existente com fonte externo, leia docs/inicio/sistemas-existentes.md, solicite seu local se faltar e use vínculo separado; não adote o modelo sobre o legado. Se is_model=true, use o onboarding: aproveite nome e problema já informados e pergunte somente o que falta. Adote a cópia do desenvolvedor conforme docs/inicio/adotar-projeto.md; nunca converta o repositório canônico. Se is_model=false, leia SOLUTION_CONTEXT.md e references/business-context.json e continue o projeto real sem repetir onboarding. Antes de criar/adotar, siga docs/inicio/system-design.md para identificar quando detalhar o desenho de sistema, e docs/inicio/arquitetura-contextual.md para avaliar e aprovar a arquitetura, e docs/inicio/especialista-dominio.md; bloqueie contexto incompleto ou pesquisa indisponível. Antes de desenhar, consulte o especialista registrado e valide sua consulta. Finalize com revisão/otimização global e coherence-check. Retomada: references/README.md. Regras do provedor não ampliam autorização.`;
  const feedbackHandoff = productName ? '\nDurante a sessão de adoção ou retomada relacionada, registre atritos observados sem esperar pedido do usuário: etapa, evidência técnica mínima e causa provável. Não registre validações normais, não trate bloqueio de ambiente como defeito do modelo e não duplique achados. Veja references/toolkit-feedback.md. No encerramento, execute npm run toolkit -- feedback-close. Se houver pacote, informe o caminho e oriente o usuário a revisá-lo e enviá-lo à pessoa responsável pelo repositório-modelo de origem. Não envie automaticamente.\n' : '';
  const instructions = `${coreInstructions}\n${readiness}\n${uxRule}\n${feedbackHandoff}`;
  if (codex || cursor) files.set('AGENTS.md', instructions);
  if (claude) files.set('CLAUDE.md', instructions);
  if (cursor) files.set(`.cursor/rules/${toolkitSlug}.mdc`, `---\ndescription: Entrada e governança da fábrica ${toolkitName}\nalwaysApply: true\n---\n\n${instructions}\nUse as skills de .cursor/skills e o núcleo em ${toolkitPath}/fabrica. ${productName?'Continue o contexto e o estado deste produto; criação/adoção não são passos de retomada.':'Ao criar ou adotar pelo Cursor, selecione --provider cursor ou --provider all conforme as ferramentas desejadas.'} Regras e perfis são instruções; não concedem permissões de execução.\n`);
  for (const [name, content] of skills) {
    if (codex) files.set(`.agents/skills/${name}/SKILL.md`, content);
    if (claude) files.set(`.claude/skills/${name}/SKILL.md`, content);
    if (cursor) files.set(`.cursor/skills/${name}/SKILL.md`, content);
  }
  for (const role of roles) {
    const instructions = `${role.description}\nLeia ${toolkitPath}/fabrica/governance.md e fabrica/skills/${role.skill}/SKILL.md sob o toolkit. Não delegue. Respeite ownership e aceite. ${role.read_only ? 'Somente leitura; não modificar arquivos.' : 'Implemente somente a fase e os arquivos autorizados.'}\nRetorne o contrato ${role.kind === 'reviewer' ? 'review' : 'return'} com fatos observados. Sem evidência suficiente, retorne blocked. Revisões independentes usam o dispatcher; este arquivo isoladamente não garante permissões.\n`;
    if (codex) files.set(`.codex/agents/${role.name}.toml`, `name = ${JSON.stringify(role.name)}\ndescription = ${JSON.stringify(role.description)}\ndeveloper_instructions = ${JSON.stringify(instructions)}\n`);
    if (claude) files.set(`.claude/agents/${role.name}.md`, `---\nname: ${role.name}\ndescription: ${role.description}\n${role.read_only ? 'tools: Read, Glob, Grep\npermissionMode: plan\n' : 'tools: Read, Glob, Grep, Edit, Write, Bash\n'}---\n\n${instructions}`);
    if (cursor) files.set(`.cursor/agents/${role.name}.md`, `---\nname: ${role.name}\ndescription: ${JSON.stringify(role.description)}\n---\n\n${instructions}\nUse a skill .cursor/skills/${role.skill}/SKILL.md. Cursor executa o fluxo na sessão nativa do editor. O dispatcher automatizado deste toolkit aceita somente Codex/Claude; este perfil não estabelece isolamento técnico nem habilita automação Cursor.\n`);
  }
  return files;
}
export function assertCoreInventory(root) {
  const identity=safeIdentity(root),prefix=`tools/${identity.name}.IA.Toolkit/`;
  const manifest=JSON.parse(readFileSync(contained(root,prefix+'fabrica/project-template.json'),'utf8'));
  if(!Array.isArray(manifest.files))throw new Error('Inventário do núcleo inválido.');
  for(const path of manifest.files){
    if(typeof path!=='string'||!path.startsWith(prefix)||!/^fabrica\/|^scripts\//.test(path.slice(prefix.length))||path.endsWith('/template-baseline.json'))continue;
    const full=contained(root,path);
    if(!existsSync(full)||!lstatSync(full).isFile())throw new Error('Arquivo do núcleo ausente: '+path+'. Use a etapa zero de recuperação antes de regenerar adaptadores.');
  }
}
export function expectedFiles(provider) {
  assertCoreInventory(repoRoot);
  const files = new Map();
  const identity = safeIdentity(repoRoot);
  const prefix = toolkitPrefix(repoRoot);
  tree(join(toolkitRoot, 'fabrica'), files, `${prefix}fabrica/`);
  tree(join(toolkitRoot, 'scripts'), files, `${prefix}scripts/`);
  for (const path of ['project.json', 'SOLUTION_CONTEXT.md', 'references/README.md', 'references/traceability-graph.json', 'references/escopo-pendente.md', 'references/project-state.json', 'references/business-context.json', 'docs/inicio/primeiro-projeto.md', 'docs/inicio/preparar-ambiente.md', 'docs/inicio/atualizar-toolkit.md', 'docs/inicio/sdd.md', 'docs/inicio/system-design.md', 'docs/inicio/arquitetura-contextual.md', 'docs/inicio/publicacao.md', 'docs/inicio/planejamento-entrega.md', 'docs/inicio/design-grafico.md', 'docs/inicio/sistemas-existentes.md', 'docs/inicio/fluxo-toolkit.md', 'docs/inicio/interfaces.md', 'docs/inicio/grafo-rastreabilidade.md', 'docs/inicio/adotar-projeto.md', 'docs/inicio/confiabilidade.md', 'docs/inicio/loop-engenharia.md', 'docs/inicio/decisao-tecnologica.md', 'docs/inicio/especialista-dominio.md', 'docs/inicio/cursor.md', 'docs/arquitetura/base.md', 'docs/arquitetura/proveniencia.md', 'THIRD-PARTY-NOTICES.md', 'AUTHORS.md'])
    if (existsSync(join(repoRoot, path))) files.set(path, readFileSync(join(repoRoot, path), 'utf8'));
  const skills = readdirSync(join(toolkitRoot, 'fabrica/skills')).map(name => [name, readFileSync(join(toolkitRoot, 'fabrica/skills', name, 'SKILL.md'), 'utf8')]);
  for (const [name, text] of providerFiles(provider, catalog.specialists, skills, {productName:identity.is_model===false?identity.name:undefined})) {
    const productEntry = identity.is_model === false ? text.replace('Continue o produto existente.', 'Antes de qualquer trabalho de produto na primeira sessão, leia references/toolkit-readiness.md e references/capability-recommendations.md; verifique capability-status antes de apresentar as recomendações como atuais. Se estiverem obsoletas, faça nova pesquisa e use capability-report para atualização preservando o histórico. Recomendações não instalam componentes. Continue o produto existente.') : text;
    files.set(name, productEntry);
  }
  return files;
}
export function install(target, provider, { dryRun = false } = {}) {
  const root = resolve(target);
  assertNoLinks(root);
  const expected = expectedFiles(provider);
  const ownershipPath = contained(root, manifestPath(root));
  const previous = existsSync(ownershipPath) ? JSON.parse(readFileSync(ownershipPath, 'utf8')) : { files: {} };
  const changed = [];
  for (const [name, text] of expected) {
    const destination = contained(root, name);
    if (!existsSync(destination)) changed.push(name);
    else {
      const current = readFileSync(destination, 'utf8');
      if (current === text) continue;
      if (previous.files?.[name] !== digest(current)) throw new Error(`conflito: ${name}; arquivo preservado`);
      changed.push(name);
    }
  }
  if (dryRun) return { status: 'planned', files: [...expected.keys()], changed: changed.length };
  for (const name of changed) {
    const destination = contained(root, name);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, expected.get(name), 'utf8');
  }
  mkdirSync(root, { recursive: true });
  const hashes = Object.fromEntries([...expected].map(([name, text]) => [name, digest(text)]));
  writeFileSync(ownershipPath, JSON.stringify({ version: 1, provider, files: { ...previous.files, ...hashes } }, null, 2) + '\n');
  return { status: 'installed', changed: changed.length, files: [...expected.keys()] };
}
export function validateInstalled(root, provider) {
  if (provider === undefined) {
    const manifest = contained(root, manifestPath(root));
    const installed = existsSync(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')) : {};
    provider = installed.provider ?? JSON.parse(readFileSync(contained(root, 'project.json'), 'utf8')).provider;
  }
  const issues = [];
  for (const [name, text] of expectedFiles(provider)) {
    const target = contained(root, name);
    if (!existsSync(target)) issues.push(`ausente: ${name}`);
    else if (normalizeLineEndings(readFileSync(target, 'utf8')) !== normalizeLineEndings(text)) issues.push(`deriva: ${name}`);
  }
  return issues;
}
