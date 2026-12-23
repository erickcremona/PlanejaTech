# IntegraTech

**Transforme uma ideia em software, com uma IA que orienta você do começo à publicação.**

O IntegraTech organiza o trabalho no Codex, Claude Code ou Cursor como uma equipe de desenvolvimento: entende seu problema, recomenda soluções, planeja, ajuda a implementar, testa e orienta a entrega. Você conversa em linguagem comum e aprova as decisões importantes. Não precisa saber programar para começar.

> Não é uma plataforma de hospedagem nem um gerador automático que promete um aplicativo pronto. É um toolkit de desenvolvimento assistido. Cada etapa depende das ferramentas, permissões e evidências disponíveis.

| Quero começar | Já tenho um sistema | Quero ver um exemplo |
| --- | --- | --- |
| [Criar meu primeiro projeto](#comece-em-três-passos) | [Evoluir meu sistema sem começar do zero](#já-tenho-um-projeto) | [Experimentar a jornada fictícia sem IA paga](docs/exemplos/atendimento/README.md) |

## Como funciona

![Seis etapas da jornada: contar o problema, receber uma recomendação, aprovar o plano, construir, testar e preparar a publicação.](docs/imagens/jornada-do-usuario.svg)

1. **Conte sua ideia.** Diga quem vai usar e o problema que deseja resolver.
2. **Entenda as opções.** A IA recomenda o caminho mais simples, com motivos, custos e limitações.
3. **Aprove o plano.** Veja o que será feito primeiro, o que ficará para depois e como será testado.
4. **Acompanhe a construção.** O agente desenvolve por partes e registra as decisões para não perder o progresso.
5. **Confira o resultado.** Você participa dos testes que exigirem sua avaliação. O agente corrige os achados e diferencia o que passou do que não foi verificado.
6. **Prepare a publicação.** O toolkit orienta como entregar aos usuários, acompanhar o funcionamento e recuperar a versão anterior, quando aplicável.

Não há uma linguagem de programação, banco de dados ou servidor obrigatório para o *produto*. A IA recomenda a tecnologia conforme a necessidade. Por exemplo, um programa local pode não precisar de servidor, enquanto um aplicativo de celular ou site tem outros requisitos de entrega.

## Mapa mental completo do IntegraTech

Quer visualizar todas as etapas, decisões e possibilidades do toolkit em um só lugar? O mapa mental panorâmico reúne a jornada completa, com a mesma identidade visual dos fluxos.

![Mapa mental completo do IntegraTech: produto novo ou existente, contexto, tecnologia, plano, execução, validação, retomada e publicação.](docs/imagens/mapa-mental-integratech-v3.svg)

## Comece em três passos

### 1. Separe sua própria cópia

No [GitHub do IntegraTech](https://github.com/erickcremona/IntegraTech), use **Use this template** para criar seu repositório, ou **Code → Download ZIP** e extraia em uma pasta nova. Não altere o modelo oficial: cada produto guarda suas próprias decisões e arquivos.

### 2. Abra a pasta no seu assistente de IA

Escolha **Codex**, **Claude Code** ou **Cursor** e abra a pasta inteira. Informe ao agente qual ferramenta está utilizando, se ele não souber. O agente começa pela **[etapa zero de preparação](docs/inicio/preparar-ambiente.md)**. Ele verifica o computador, explica o que falta e pede autorização antes de instalar as ferramentas básicas. Você não precisa instalá-las manualmente quando o ambiente permitir o preparo automático. A adoção só avança quando as dependências obrigatórias são verificadas. As ferramentas do seu produto são escolhidas e preparadas depois da descoberta, com sua autorização.

### 3. Envie uma mensagem simples

> Quero criar o AgendaFacil para organizar agendamentos e evitar horários duplicados. Ajude-me a entender o problema, recomende a solução mais simples e apresente um plano antes de implementar. Explique o que eu preciso decidir em linguagem que eu consiga entender, considerando também custo e publicação.

Você pode escrever com suas palavras. A IA deve aproveitar os fatos já fornecidos e perguntar apenas o que falta. O primeiro resultado esperado é a intenção registrada e um próximo passo claro, não um produto já pronto.

[Guia passo a passo do primeiro projeto](docs/inicio/primeiro-projeto.md) · [Como funciona a adoção](docs/inicio/adotar-projeto.md)

## Já tenho um projeto

Não crie outra aplicação só para adotar o toolkit. Se seu projeto ainda não usa o IntegraTech, peça:

> Quero evoluir um sistema que já existe. Analise o que ele faz, preserve o código na pasta original e me ajude a planejar as melhorias sem perder o trabalho que já fiz.

O agente analisa o sistema, mantém sua origem e separa a gestão de cada produto. Não deve alterar código na etapa de vínculo. A implementação futura depende do plano e da autorização aplicáveis. Se já usa o IntegraTech, peça apenas a retomada, mantendo contexto, planos e aceites.

[Como trabalhar com sistemas existentes](docs/inicio/sistemas-existentes.md)

## E quando eu não souber o que fazer?

![Fluxo de retomada: o agente consulta o progresso. Se puder, executa a próxima ação autorizada; se faltar decisão ou houver bloqueio, explica e aguarda a decisão ou a solução antes de retomar.](docs/imagens/continue-sem-se-perder.svg)

Esse fluxo não exige que você saiba comandos. O agente deve informar onde o projeto está, o que funcionou, o que falta e por que está pedindo sua ajuda. Se uma etapa não pôde ser executada, não deve fingir que passou, ignorar o controle de segurança ou repetir chamadas potencialmente pagas sem sua autorização.

### Exemplos do que você pode pedir

| Quando | Diga ao agente |
| --- | --- |
| Quero entender o plano | “Qual é a maneira mais simples? Quanto pode custar e o que ficará para depois?” |
| Quero acompanhar | “Em que etapa estamos e o que falta para continuar?” |
| Quero uma tela | “Mostre a proposta de interface antes de desenvolver para eu aprovar.” |
| Quero testar | “Teste os principais fluxos e descreva o que devo conferir.” |
| Apareceu um erro | “Explique a causa, o que ainda pode avançar e o caminho mais seguro para resolver.” |
| Quero publicar | “Oriente a publicação, custos, permissões, testes e recuperação antes de eu autorizar.” |

## Da primeira versão à publicação

![Seis etapas para lançamento: planejar, preparar a versão, homologar, aceitar, publicar e operar.](docs/imagens/do-teste-a-producao.svg)

O destino depende do que você está criando:

| Produto | O que a equipe orienta |
| --- | --- |
| Programa no computador | Instalação, testes locais, distribuição e atualizações. |
| Aplicativo de celular | Conta da loja, requisitos, testes em aparelho, revisão e publicação. |
| Site ou serviço | Hospedagem adequada, segurança, domínio quando necessário, backups, monitoramento e recuperação. |

O IntegraTech ajuda a organizar esses passos, mas publicação externa, compras, instalação de componentes e ações em contas dependem de autorização e capacidade real. Um pacote criado não comprova que o aplicativo funciona no destino. A entrega de arquivos locais pode ser automatizada; nuvem e lojas têm procedimentos próprios. O agente deve indicar o que depende de você ou de um serviço externo.

[Planejamento de entrega](docs/inicio/planejamento-entrega.md) · [Publicação e operação](docs/inicio/publicacao.md)

## Segurança, custos e confiança

- Você decide antes de fazer uma mudança de escopo, gastar dinheiro, instalar ferramentas ou publicar.
- O agente deve usar somente os arquivos necessários; dados reais, documentos privados, segredos e credenciais não devem ser enviados a uma IA externa sem autorização específica. Detecção de padrões não garante anonimização perfeita.
- Testes e revisões ficam vinculados à versão examinada. O toolkit diferencia teste real, simulação e etapa não verificada.
- Revisões via IA podem consumir a franquia ou gerar custo conforme seu provedor. O toolkit não controla o faturamento externo e não transforma assinatura em créditos de API.
- O modo de validação local usa as permissões do ambiente. Não presume isolamento do sistema operacional nem compatibilidade universal.

[Capacidades e limites comprovados](docs/inicio/confiabilidade.md) · [Privacidade e segurança](SECURITY.md)

## Veja o que já foi comprovado

[![CI geral Linux e Windows](https://github.com/erickcremona/IntegraTech/actions/workflows/validate.yml/badge.svg?branch=main)](https://github.com/erickcremona/IntegraTech/actions/workflows/validate.yml?query=branch%3Amain)

Os testes verificam o funcionamento do toolkit em situações controladas. Cada projeto ainda precisa das suas próprias verificações no ambiente e nas ferramentas escolhidas.

- [Exemplo Atendimento](docs/exemplos/atendimento/README.md): jornada reproduzível com dados fictícios, sem modelos pagos; distingue simulação de teste observado.
- [Experiências reais e métricas de adoção](docs/validacao/adocao-e-metricas.md): evidências e limitações, não garantias universais.
- [Matriz de ambientes e provedores](docs/inicio/confiabilidade.md#matriz-de-capacidades): saiba o que está implementado e o que precisa de prova adicional.

## Para quem quer se aprofundar

<details>
<summary>Abra os guias e comandos técnicos</summary>

O agente usa `product-status` para orientar a próxima ação, `doctor --quick` para diagnóstico, `release-preflight` para antecipar a entrega e `sdd-status` para retomar o plano aprovado. Não precisa decorar comandos. Se quiser operar diretamente, leia os guias abaixo.

- [Fluxo completo do toolkit](docs/inicio/fluxo-toolkit.md), [SDD](docs/inicio/sdd.md), [loop assistido e validação](docs/inicio/loop-engenharia.md), [retomada](references/README.md).
- [Decisão de tecnologia](docs/inicio/decisao-tecnologica.md), [arquitetura contextual](docs/inicio/arquitetura-contextual.md), [desenho de sistema](docs/inicio/system-design.md), [pesquisa e especialista de domínio](docs/inicio/especialista-dominio.md).
- [Interfaces e acessibilidade](docs/inicio/interfaces.md), [design gráfico](docs/inicio/design-grafico.md), [rastreabilidade](docs/inicio/grafo-rastreabilidade.md), [isolamento Windows](docs/inicio/isolamento-windows.md), [Cursor](docs/inicio/cursor.md).
- [Manual de comandos](tools/IntegraTech.IA.Toolkit/README.md), [feedback de adoção](docs/inicio/triagem-feedback-adocao.md), [arquitetura do modelo](docs/arquitetura/base.md).

Para verificar a base: `npm run verify` (testes, contratos, adaptadores e materialização do modelo; não executa IA real). Use `npm run toolkit -- help` para as demais rotas. Validações de produto dependem das ferramentas e da tecnologia aprovadas no plano. Use [a versão textual do fluxo completo](docs/inicio/fluxo-toolkit.md) ou volte ao [mapa mental completo](#mapa-mental-completo-do-integratech).

Ao manter o modelo, atualize a documentação, os arquivos controlados/baseline e testes juntos. Projetos já adotados não são atualizados silenciosamente; preserve personalizações e históricos.

</details>

## Uso e colaboração

Qualquer pessoa pode utilizar o IntegraTech e criar seu próprio projeto. A manutenção do repositório oficial e o envio de propostas de alteração (pull requests) são reservados aos colaboradores autorizados pelo responsável.

Se tiver dificuldade ou uma sugestão, relate sua experiência nas [Issues do GitHub](https://github.com/erickcremona/IntegraTech/issues), sem anexar chaves, documentos privados ou dados de clientes. [Orientações para colaboradores](CONTRIBUTING.md) · [Como relatar vulnerabilidades](SECURITY.md) · [Histórico de mudanças](CHANGELOG.md).

Criado por **[Erick Cremona](https://www.linkedin.com/in/erick-cremona-6983a1383/)**. [Autoria](AUTHORS.md) · [Licença e avisos de terceiros](THIRD-PARTY-NOTICES.md).
