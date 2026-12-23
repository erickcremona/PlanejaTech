# Demonstração: Atendimento

Veja a jornada de uma pequena entrega local, da intenção de adoção ao ensaio de homologação e produção, passando pelo SDD e pela retomada. Este é um exemplo fictício, não uma stack sugerida para outros produtos. Não instale dependências, cadastre chaves ou envie dados. Use Node.js 24.14.0 ou superior e mantenha o modelo oficial sem adoção.

## Experimente agora

Na raiz do repositório:

```sh
node --test docs/exemplos/atendimento/atendimento.test.mjs
```

Resultado esperado: dois testes aprovados, sem conexão externa, credenciais ou IA. O arquivo [atendimento.mjs](atendimento.mjs) contém a implementação didática e [atendimento.test.mjs](atendimento.test.mjs) os critérios executáveis. Os registros ficam em memória: não há interface, banco, armazenamento permanente nem dados de usuários.

## Da ideia à entrega

Este roteiro documenta decisões **exemplificativas**, não aceites do usuário. O ensaio SDD abaixo usa aceites e recibos sintéticos em diretórios temporários exclusivos de teste.

| Momento | Exemplo de Atendimento | Evidência ou saída esperada |
|---|---|---|
| Intenção de adoção | Nome Atendimento, problema e provedor em uma cópia temporária do modelo. | Prévia, intenção e retomada executadas; não equivale a adoção autorizada. |
| Planejamento de entrega | Módulo sem serviço remoto, distribuído como arquivo local. | `release-preflight` real indica trabalho pendente e itens não aplicáveis conforme a estratégia. |
| Contexto | Atendentes perdem solicitações sem responsável. O resultado desejado é acompanhar cada solicitação. | Contexto registra problema, regras, restrições e escopo. |
| Decisão | Para demonstrar o recorte, usar JavaScript em memória e testes nativos Node, sem servidor ou dependências. Não é uma recomendação tecnológica para um atendimento real. | Escolha justificada pelo objetivo limitado do exemplo; em um produto real, pesquisar a tecnologia e solicitar aprovação humana. |
| Plano SDD, cenário 1 | Registrar solicitação com assunto e responsável obrigatórios. | Teste de registro: recebe assunto e responsável, rejeita valores vazios e gera identificador único. |
| Plano SDD, cenário 2 | Listar solicitações existentes, na ordem de registro, sem alterar o histórico. | Teste de consulta: lista completa, ordenada e sem alteração indireta; os dois cenários compartilham uma tarefa no ensaio integrado. |
| Execução e validação | Implementar os dois cenários da tarefa; validar cenário e congelar candidato/testes. | Testes da implementação didática realmente executados; o ensaio SDD mostra os estados, bloqueios e vínculos. |
| Retomada | Confirmar o próximo passo por meio de plano e checkpoint, sem repetir fase concluída. | O ensaio integrado confirma a retomada e a preservação do checkpoint sem repetir a tarefa. |
| Preparação e homologação | Empacotar o módulo como um arquivo local, copiar mediante aceite de ensaio e executá-lo no destino de homologação. | Hash da versão, resultado do Node e evidência de validação vinculada ao manifesto/recibo. |
| Ensaio de produção local | Preparar um destino distinto para a mesma versão. | Bloqueio até homologação validada, comprovação de novo aceite e execução real de smoke no destino. Não publica produto ao público. |

## Percorra o exemplo completo com o motor SDD, sem chamar um modelo

A partir da raiz, execute:

```sh
node --test docs/exemplos/atendimento/atendimento.test.mjs docs/exemplos/atendimento/fluxo-sdd.test.mjs
```

Resultado esperado: três testes aprovados, sem chamadas a IA. O ensaio [fluxo-sdd.test.mjs](fluxo-sdd.test.mjs) usa o **mesmo código e testes acima**, em áreas temporárias separadas: a intenção é exercitada numa cópia do modelo com baseline real; o projeto usado no SDD representa um estado pós-adoção de fixture, sem simular uma adoção aprovada como se fosse real. Para manter a execução curta, agrupa os dois cenários em uma fase e tarefa SDD. A preparação, o levantamento, o aceite e o dispatcher de revisões são fixtures sintéticos deliberados. O ensaio:

1. Registra e retoma a intenção de adoção com o mecanismo real. Não altera a identidade da cópia do modelo.
2. Planeja a entrega desde a descoberta com `release-preflight` real, sem preparar infraestrutura nem liberar publicação.
3. Monta o contexto, a especificação, o desenho técnico, o plano e o recibo sintético de aceite vinculados por hash.
4. Executa o plano em dry-run e materializa suas tarefas pelo motor real.
5. Congela os testes originais, inicia a tarefa e materializa o candidato com a implementação didática.
6. Executa os dois testes pelo validador real do toolkit, com o perfil Node. A execução é `host_controlled`, com isolamento `unverified`; não representa confinamento do sistema operacional.
7. Injeta pareceres explicitamente sintéticos de código e segurança, sem provedor de IA.
8. Registra o checkpoint **do ensaio sintético**, retoma pelo motor real e confirma que o plano e o checkpoint não são regravados nem a revisão repetida.
9. Gera um artefato a partir do módulo validado (cópia byte a byte; não precisa compilar), prepara a release e verifica que um dry-run ou a falta de aceite não distribuem o arquivo.
10. Distribui em uma pasta temporária de homologação mediante aceite sintético. Confere o hash, importa o arquivo do destino em **outro processo Node**, registra solicitação, consulta e rejeita dados inválidos (smoke real). A distribuição por si só não comprova saúde.
11. Verifica que mudar o manifesto para produção sem homologação validada mantém o bloqueio. Registra a observação vinculada ao manifesto e ao recibo de homologação com `release-validate`.
12. Prepara a produção local da mesma versão para outro destino, fixa no manifesto o hash da validação de homologação, rejeita o aceite antigo de homologação e registra o aceite sintético distinto, distribui, executa o smoke real e registra a validação de produção. Confere que ambas as cópias e o registro de homologação continuam íntegros. Consulta a jornada com `product-status` sem informar o ID, comprovando a seleção da única versão, a distinção entre arquivo distribuído e validado e o próximo passo de operação após validar produção local.

Nenhum arquivo é instalado no computador do usuário ou enviado a uma loja, serviço de hospedagem, VPS ou conta real. A palavra “produção” identifica somente um estágio e uma pasta descartável do ensaio. Os registros de critérios operacionais, inclusive rollback, são de fixture; não constituem teste de recuperação de uma infraestrutura ou garantia de operação real.

As funções de suporte estão em [jornada-release.mjs](jornada-release.mjs).

O diretório temporário é removido ao final. Esses aceites e pareceres não têm valor para outros projetos ou para uma entrega de produção. Um host com subprocessos indisponíveis pode bloquear o teste; não o trate como aprovação.

## Veja também dependências e troca de plano em duas fases

A partir da raiz, execute a suíte existente do IntegraTech:

```sh
node --test tools/IntegraTech.IA.Toolkit/tests/sdd-workflow.test.mjs
```

A suíte usa outro recorte sintético de Atendimento e executa os mecanismos reais do toolkit: contexto, preparação/especialista, especificação, plano, aceite vinculado por hash, ação SDD, tarefas, candidato, validação/revisões, checkpoints e retomada. Ela cria e remove cópias temporárias; não altera o estado de um projeto real. Abra [sdd-workflow.test.mjs](../../../tools/IntegraTech.IA.Toolkit/tests/sdd-workflow.test.mjs) para seguir o caso `SDD resumes the original workspace after preparing a separate plan, but rejects mixed inventories`, que:

1. Materializa o plano A e inicia a tarefa de registro.
2. Registra candidato, validação e revisões por meio de respostas simuladas; gera checkpoint no ensaio.
3. Prepara o plano B em uma cópia separada, sem alterar o histórico do plano A.
4. Retoma A, verifica que a tarefa de listagem está pronta e que concluir novamente o registro não reexecuta o ciclo.
5. Rejeita a mistura de inventários e uma alteração de teste sem a revisão correspondente.

Os demais casos percorrem dependências, conclusão das duas fases e rejeição de evidências incompatíveis. O relatório esperado do Node tem zero falhas.

**O que foi testado:** operações da implementação didática; execução desses mesmos testes pelo validador real e seu vínculo ao checkpoint no ensaio integrado; transições, contratos, digests e bloqueios reais do motor SDD na suíte existente, que usa seu próprio código mínimo de fixture. No ensaio integrado, a validação Node é real; a pesquisa, os aceites e pareceres são sintéticos. Na suíte existente, as observações de I/O de validação e revisão também são simuladas. A distribuição local e as duas execuções de smoke do exemplo são reais, mas os aceites e registros de prontidão são de fixture. Portanto não há prova de revisão independente por IA, confinamento real, aceite do produto, operação externa nem certificação de produção. Não copie esses registros para um projeto efetivo e não promova o exemplo a produção.

## Como iniciar um projeto próprio

Crie sua própria cópia do IntegraTech. Abra-a no provedor de IA e descreva o problema em linguagem natural. Acompanhe a [entrada guiada](../../inicio/primeiro-projeto.md). Para usar o SDD em um produto efetivo, consulte [o guia do SDD](../../inicio/sdd.md) e obtenha os aceites, pesquisas e evidências reais exigidos pelo contexto; a aplicação em memória e os registros sintéticos deste exemplo não liberam implementação de negócio.
