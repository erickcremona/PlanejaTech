# Guia técnico e histórico de desenvolvimento

> Conteúdo técnico preservado do README na revisão `f49de17018570a6c99e8df5f32c069424724cde0`. Os blocos de descoberta e de estado abaixo registram o contexto histórico, não o andamento atual. Consulte os registros oficiais de contexto, estado, arquitetura e plano antes de iniciar qualquer alteração; o [README para professores](../README.md) é a porta de entrada do produto.

# PlanejaTech

## Estúdio de planejamento — Web, Desktop e Android

**[Escolha sua interface e baixe a versão compilada](../interfaces/README.md).** As três versões são compiladas e testadas juntas a cada alteração; somente o conjunto aprovado é disponibilizado como pré-versão pública de homologação. [Downloads diretos atualizados](https://github.com/erickcremona/PlanejaTech/tree/compilacoes) · [Histórico](https://github.com/erickcremona/PlanejaTech/releases).


Planeje por turma e período, prepare aulas ou vivências, cadastre alunos, registre frequência, avaliações e observações, organize agenda e materiais, e gere documentos de apoio. O professor trabalha localmente, inclusive offline; a assistência de IA é opcional e exige configuração e autorização. Escola e turno são opcionais, e a lista **Buscar / adicionar** permite cadastrar opções sem sair do formulário.

Para experimentar a versão Windows de homologação, obtenha o pacote portátil verificável do workflow correspondente, extraia-o em uma pasta e abra `Abrir-PlanejaTech.cmd`. O navegador é apenas a interface: o servidor e os dados ficam neste computador. Não é necessário instalar Node ou um banco separado. Não desative proteções do Windows. Use exclusivamente dados fictícios até concluir a homologação e os pareceres formais.

**Estúdio Criativo (primeiro incremento):** modelos locais de histórias, artes, cartões, jogos, rotina visual e vivências. Escolha uma turma opcional, a faixa, o tema e os materiais, revise/edite, salve na biblioteca, duplique e imprima em A4. Ilustrações locais originais, opção econômica e ajuda textual contextual pelos controles existentes. Rotina visual reordenável, portfólio pedagógico e comunicado à família revisáveis, exclusivamente locais. Novas imagens por provedor ainda dependem de integração específica e autorização de custo; nenhuma geração paga automática.

O aplicativo prepara a disponibilidade da IA automaticamente ao abrir, sem perguntar se deve carregar os modelos. Você escolhe se deseja conectar sua conta, selecionar um modelo e confirmar cada pedido de geração. Se a prova do cofre ou a conexão não estiver disponível, o planejamento offline funciona normalmente. Nenhuma chamada paga é ativada automaticamente.

A atualização mantém a base local e o cofre separados; as migrações v15/v16/v17 criam backup SQLite privado antes de atualizar o banco anterior. Não abra o banco migrado com versões antigas. O protótipo aprovado, o histórico de desenvolvimento e os limites estão em [encerramento da evolução web](../docs/planos/estudio-web-final/plan.md). O estado oficial do SDD e a liberação de produção permanecem separados.


Produto em desenvolvimento com fábrica de engenharia dedicada ao seu contexto.

[Relatório inicial de prontidão do toolkit](../references/toolkit-readiness.md) e [recomendações de plugins, skills, agents e ferramentas](../references/capability-recommendations.md) devem ser apresentados antes de iniciar trabalho de produto. Antes de apresentar recomendações como atuais, execute `capability-status`; se o relatório estiver obsoleto, faça nova pesquisa e atualize-o com `capability-report`.

A implementação segue a decisão tecnológica aprovada e o plano do produto, usando as capacidades disponíveis. Criação e adoção não geram scaffold de produto nem instalam recomendações.

## Contexto do produto

Ajudar professores a efetuar o planejamento de aulas e outros planejamentos pedagógicos, reduzindo o trabalho manual sem substituir a decisão pedagógica.

Público: Professor do Ensino Fundamental (anos iniciais e finais), usuário individual; Coordenação pedagógica, destinatária dos documentos de planejamento, sem conta obrigatória; Estudantes beneficiados indiretamente, sem cadastro individual inicial.

### Resultados esperados

- Reduzir elaboração repetitiva e reaproveitar informações do planejamento do período nas aulas
- Organizar habilidades, conteúdos, metodologia, recursos e avaliação em linguagem familiar ao professor
- Gerar documentos editáveis e para conferência conforme o padrão de sua escola
- Permitir trabalho offline, preservando dados e retomada
- Assistência de IA facultativa e configurável pelo professor, com decisão pedagógica humana

### Escopo registrado

- Primeira entrega: planejamento integrado, individual e local para professores do Ensino Fundamental brasileiro, extensível a outros segmentos
- Cadastro de turmas e disciplinas; calendário e período configurável (mensal, bimestral ou outro)
- Seleção de habilidades BNCC e adaptação a orientações curriculares e modelos documentais da escola
- Plano do período e plano de aula vinculado, com objetivos, conteúdos, metodologia, atividades, recursos, avaliação e tempo
- Registro do realizado, replanejamento, duplicação e adaptação sem perder plano anterior
- Exportação local em Word (DOCX) e PDF, conforme modelo configurável da escola
- IA opcional: sugestões e rascunhos revisáveis, provedor/modelo escolhidos pelo professor; recursos essenciais independentes de IA
- Backup e restauração local; distribuição inicial instalável em Windows 10/11

### Critérios de sucesso

- Em um cenário fictício, o professor cria turma, disciplina, período e plano de aula vinculado sem repetir dados já informados, adapta uma cópia, registra realização e replaneja
- O professor encontra habilidades com códigos e fonte curricular verificável; sugestões de IA não substituem a referência oficial
- O plano fictício pode ser exportado em DOCX e PDF, com conteúdo e modelo conferidos e sem alterar o original
- O produto instalado em Windows 10 e 11 x64 funciona sem internet e sem instalar separadamente banco, Codex ou ferramentas de desenvolvimento; dados reaparecem corretamente após fechar e reabrir e em restauração de backup
- IA desativada não realiza chamadas; seu uso opcional exige configuração e autorização, revisão do resultado e controles verificáveis de gasto
- Comparação acompanhada com professor e planejamento equivalente mede tempo, retrabalho e clareza sem impor redução fictícia de tempo; metas quantitativas serão acordadas após observar a linha de base

Os fatos e as dúvidas atuais estão em references/business-context.json; consulte esse registro antes de continuar. Este resumo descreve o ponto de partida e deve acompanhar a evolução do produto.

## Estado e próximo passo

A identidade, as decisões técnicas e a fábrica de PlanejaTech estão registradas. Na materialização, a fase registrada é discovery e os gates de escopo/plano permanecem pendentes.

**Próximo passo:** leia references/project-state.json para confirmar o estado atual, revise o escopo e as dúvidas já registrados, consulte o especialista de domínio e prepare a próxima fase com critérios de aceite. Implemente somente após os aceites aplicáveis. Não reinicie cadastro, renomeação ou perguntas já respondidas.

## Decisões técnicas registradas

Stack aprovada: Node.js 24 LTS / React 19 / Vite 8 / SQLite. Tecnologias selecionadas: Node.js 24.24.0, React 19.3.1, Vite 8.3.7, SQLite com adaptador isolado; node:sqlite candidato a validar. Apresentação registrada: Aplicativo Windows instalado por usuário, aberto no navegador local, sem hospedagem online. Consulte references/technology-decision.json para justificativas e fontes. A arquitetura aprovada está em references/architecture-decision.json; system design é incluído no desenho SDD somente se os requisitos justificarem, conforme docs/inicio/system-design.md; siga docs/inicio/arquitetura-contextual.md para reavaliar mudanças e preservar seus limites.

Domínio pesquisado: Planejamento pedagógico individual no Ensino Fundamental brasileiro. O especialista está registrado em references/domain-specialist.json e deve ser consultado por funcionalidade.

Interface selecionada: react-vite 19.3.1. Consulte references/interface-profile.json e o briefing de UX/UI; a referência visual aprovada orienta o produto. Preparação não instala frontend nem aprova funcionalidades.

## Trabalhe neste produto

Peça ao agente: “Retome PlanejaTech, confira contexto, decisões e estado atual e proponha o próximo passo autorizado.” Você não precisa conhecer comandos: a fábrica consulta product-status e explica onde está, o que falta e quem pode agir. Antes de aprovar o plano, peça orientação sobre como distribuir, testar e operar a versão; a fábrica usa release-preflight para preparar a estratégia proporcional ao contexto.

[Retomada do produto](../references/README.md) · [Arquitetura](../docs/arquitetura/base.md) · [Fábrica dedicada](../tools/PlanejaTech.IA.Toolkit/README.md) · [Planejamento da entrega](../docs/inicio/planejamento-entrega.md) · [Publicação e operação](../docs/inicio/publicacao.md).

## Validação

```powershell
npm test
npm run check
```

Estes comandos verificam o toolkit. Antes de aprovar o plano do produto, rode npm run toolkit -- validation-host no executor previsto e registre as capacidades e os limites observados.

## Referências operacionais

[Fluxo de uso do toolkit](../docs/inicio/fluxo-toolkit.md) · [Loop assistido](../docs/inicio/loop-engenharia.md) · [Interfaces](../docs/inicio/interfaces.md) · [System design contextual](../docs/inicio/system-design.md). Os manuais gerais são apoio técnico; o contexto e o estado deste produto definem o trabalho atual.

Git, remotos existentes e arquivos pessoais foram preservados. Adoção não autoriza push, deploy ou implementação sem os gates aplicáveis.

## Autoria da ferramenta

**Ferramenta-base criada por [Erick Cremona](https://www.linkedin.com/in/erick-cremona-6983a1383/).**

Este crédito identifica o criador da ferramenta de desenvolvimento. Não atribui a autoria dos produtos gerados, adotados ou desenvolvidos com ela a Erick Cremona; cada produto mantém seus próprios responsáveis e colaboradores.

Os avisos de licença e os créditos de terceiros permanecem em [THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md).

Este projeto foi criado com base no [IntegraTech](https://github.com/erickcremona/IntegraTech).

A menção acima acompanha os projetos criados ou adotados com a ferramenta e registra sua origem, preservando a identidade e a autoria próprias de cada produto.

### Opção desktop Windows (candidata de homologação V6.5)
A interface Estúdio continua disponível na web local, sem hospedagem externa. O frontend desktop adicional utiliza os mesmos componentes e registros; os lançadores atualizados compartilham uma trava de sessão para evitar uso simultâneo. Feche uma versão antes de abrir a outra. A opção desktop terá instalador clássico por usuário (sem Node instalado à parte nem certificado próprio obrigatório). Pode haver alertas/bloqueios do Windows; não desative proteções. O pacote e os resultados ficam no workflow [Desktop Windows development validation](https://github.com/erickcremona/PlanejaTech/actions/workflows/planeja-desktop.yml), quando a execução completar. Não é uma publicação de produção: Windows 10/11 cliente, assinatura/revisões formais e testes nativos manuais permanecem separados. Use somente dados fictícios.

## Android (candidato de homologação)

O terceiro frontend utiliza a mesma interface adaptável e os módulos locais do PlanejaTech em uma janela Android. Os dados do celular ficam no armazenamento privado do próprio aplicativo, separados do computador; não há sincronização automática. O pacote de homologação será fornecido após os testes automatizados em emulador, com validação em aparelho físico ainda separada. A preparação de catálogo de IA não exige pergunta ao abrir, mas conectar a conta e autorizar a geração continuam escolhas do professor. Não introduza dados reais até concluir homologação e revisões formais. [Plano Android](../docs/planos/estudio-android/design.md).
