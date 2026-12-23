# Etapa zero: preparar ou recuperar o computador

Abra a cópia do toolkit no Codex, Claude Code ou Cursor e peça: **“Prepare meu ambiente para adoção. Explique o que falta e peça minha autorização antes de instalar.”**

O agente conduz os comandos abaixo. Não é necessário saber instalar Node, configurar PATH ou escolher uma tecnologia. A descoberta pode começar em conversa; a adoção só é materializada quando as ferramentas obrigatórias e a verificação da cópia passarem.

## 1. Diagnosticar e obter autorização

No Windows, o agente usa PowerShell nativo; em Linux/macOS, shell POSIX. Os launchers estão dentro de `tools/<Nome>.IA.Toolkit/scripts/` e **não exigem Node ou npm para diagnosticar**.

Exemplo Windows na raiz da cópia:

```powershell
& .\tools\PlanejaTech.IA.Toolkit\scripts\bootstrap.ps1 -Mode Check
```

Exemplo Linux/macOS:

```sh
sh tools/PlanejaTech.IA.Toolkit/scripts/bootstrap.sh --check
```

O básico é Node.js (mínimo 24.14.0), curl para a pesquisa HTTPS e Git quando a cópia é um checkout Git; npm é conveniente, mas opcional. Em uma pasta ZIP, Git não é pré-requisito da adoção. O diagnóstico não instala, não cadastra contas, não consulta modelos e não demonstra acesso HTTPS. Saída de versão não comprova permissões ou isolamento. Se houver bloqueio de execução, diagnostique; não reinstale por tentativa, reduza proteções ou eleve privilégios automaticamente.

Explique em linguagem simples por que cada ferramenta falta, fonte, versão e efeitos. Pergunte: “Posso instalar estas ferramentas necessárias? Sem elas, a adoção não pode seguir.” Uma autorização de instalação não autoriza compras, termos não apresentados, elevação ou ferramentas futuras.

## 2. Instalar somente as ferramentas autorizadas

O agente executa uma ferramenta por vez:

```powershell
& .\tools\PlanejaTech.IA.Toolkit\scripts\bootstrap.ps1 -Mode Install -Dependency node -Approve
& .\tools\PlanejaTech.IA.Toolkit\scripts\bootstrap.ps1 -Mode Install -Dependency curl -Approve
& .\tools\PlanejaTech.IA.Toolkit\scripts\bootstrap.ps1 -Mode Install -Dependency git -Approve
```

```sh
sh tools/PlanejaTech.IA.Toolkit/scripts/bootstrap.sh --install node --approve
sh tools/PlanejaTech.IA.Toolkit/scripts/bootstrap.sh --install curl --approve
sh tools/PlanejaTech.IA.Toolkit/scripts/bootstrap.sh --install git --approve
```

Execute apenas as linhas correspondentes às ferramentas efetivamente faltantes ou autorizadas. Se já existir a versão compatível, reutilize. O launcher oferece Node portátil v24.24.0 para Windows x64/ARM64, Linux x64/ARM64 (binário oficial glibc) e macOS Intel/Apple Silicon, com hash fixado da [publicação oficial](https://nodejs.org/en/blog/release/v24.24.0). A manutenção deve atualizar os pins em releases de segurança. Um cache divergente nunca é executado; durante uma reinstalação autorizada, o arquivo antigo é preservado em quarentena depois de conferir o novo download. O executável/cache fica fora do checkout, na área do usuário; não modifica PATH global nem instala npm à força. A opção portátil Linux exige cliente HTTPS (curl ou wget), tar e um verificador SHA-256. Windows usa PowerShell e HTTPS, sem precisar de curl para baixar Node. Valide o hash antes de executar.

Curl e Git usam WinGet por usuário no Windows, Homebrew já disponível ou apt/dnf com privilégios que o ambiente já possua. Não há instalação automática de gerenciadores nem elevação. Se o gerenciador não estiver disponível, não suportar instalação por usuário ou o download for bloqueado, o especialista apresenta o caminho oficial alternativo e solicita somente a intervenção indispensável. Se a política de scripts PowerShell impedir a abertura, não use bypass nem mude política global; o agente orienta a execução autorizada do arquivo confiável conforme as regras do computador. Se a plataforma/runtime for incompatível, proponha ambiente suportado em vez de afirmar que foi preparado.

## 3. Recuperar o próprio toolkit

Se faltar um arquivo canônico, não regenere baseline nem copie a versão mais recente indiscriminadamente.

- Em modelo Git, o reparo tenta recuperar arquivos ausentes do commit local, vinculados ao baseline.
- Em ZIP, use uma cópia íntegra da mesma versão, ou informe o **SHA completo** do commit oficial; a ferramenta baixa apenas os arquivos ausentes e o baseline por HTTPS, sem redirecionamento, e compara hashes antes de gravar.
- Em produto adotado, use o journal de adoção aplicado (`--journal`) ou um backup/manifesto instalado da mesma versão. Não substitua o produto por arquivos do modelo oficial. Se o próprio script de reparo estiver ausente, execute o script da cópia confiável apontando para a cópia que precisa de recuperação.

Prévia (não altera a cópia) e aplicação (somente após autorização):

```sh
sh tools/PlanejaTech.IA.Toolkit/scripts/bootstrap.sh --repair --repo . --source /copia-confiavel
sh tools/PlanejaTech.IA.Toolkit/scripts/bootstrap.sh --repair --repo . --source /copia-confiavel --apply
# alternativa: --ref SHA_COMPLETO ou --journal CAMINHO
```

No Windows use `-Mode Repair -Arguments @('--repo','.','--source','C:\copia-confiavel')` e acrescente `'--apply'` à lista após autorização. O reparo não sobrescreve arquivos existentes, não mexe em dados, contextos, aceites ou estado do produto. Arquivo alterado é preservado e relatado; falta de baseline/identidade confiável bloqueia, não presume recuperação. Se faltar apenas skill/agente do provedor, execute a prévia de `install --provider PROVEDOR --dry-run` e aplique sem `--dry-run` após conferir conflitos. A instalação é local, não requer outro agente de IA.

## 4. Confirmar a preparação

Execute a CLI usando o runtime disponível ou os launchers:

```sh
sh tools/PlanejaTech.IA.Toolkit/scripts/bootstrap.sh --run doctor --quick --provider codex
sh tools/PlanejaTech.IA.Toolkit/scripts/bootstrap.sh --run dependencies --provider codex
sh tools/PlanejaTech.IA.Toolkit/scripts/bootstrap.sh --verify
```

PowerShell: `-Mode Run -Arguments @('doctor','--quick','--provider','codex')`, `-Mode Run -Arguments @('dependencies','--provider','codex')` e `-Mode Verify`. Se usar Claude, informe `claude`, e para Cursor, `cursor`. Com Node do sistema e npm disponíveis, os comandos tradicionais continuam válidos. Use o launcher novamente para reutilizar o Node portátil. A evidência de verify deve ser da cópia e do ambiente atuais. Não confunda a checagem inicial com o aceite da adoção. Observe também `research_route` no diagnóstico de dependências: um proxy sem política verificável bloqueia a coleta oficial, não a conversa de descoberta. Providencie cedo um executor autorizado com DNS e HTTPS direto ou uma rota verificável; não desligue o proxy ou TLS para forçar a coleta. A ausência de proxy não prova conectividade.

## 5. Preparar a tecnologia do produto, depois da descoberta

Após entender a necessidade, os especialistas recomendam a tecnologia e incluem na alternativa selecionada os requisitos locais indispensáveis (`required_tools`). Cada ferramenta possui identificador, versão mínima e motivo. Só declare lista vazia se nenhuma ferramenta adicional for indispensável à adoção. O diagnóstico `technology-check` sonda as ferramentas registradas por versões, sem executar comandos arbitrários do documento. Atualmente há sondagens para node, npm, git, curl, python, dotnet, java, javac, go, rustc, cargo, docker, cmake e adb; identificador não suportado exige diagnóstico apropriado antes de desbloquear. A lista não é uma escolha de stack nem uma promessa de build.

Apresente ao usuário a recomendação, custos, ferramentas que ainda faltam e seus motivos. **Peça autorização para o agente instalar/atualizar as ferramentas necessárias à tecnologia aprovada**, seguindo as skills e fontes oficiais, preferindo instalação por usuário. Não instale ferramentas de alternativas descartadas nem obrigue uma tecnologia específica. Repita `technology-check`. Criação/adoção bloqueiam quando o inventário estiver ausente ou qualquer ferramenta declarada não for verificada. Para requisitos sem sondagem implementada, não invente prova ou retire o requisito: prepare a sondagem adequada. Os gates de produto, testes, rede, revisores, segurança e publicação permanecem independentes.

Em caso de recusa, política do computador, rede ou falta de permissões, informe o que continua disponível e o motivo concreto do bloqueio. Preserve a intenção de adoção e retome após a solução, sem repetir perguntas.
