# Evidências de uso e oportunidades de medição

Registro de manutenção do modelo, não certificação. Atualizado em 22/12/2026. As referências a projetos adotados resumem atritos técnicos sanitizados identificados durante desenvolvimento e QA; não incluem documentos, dados, credenciais ou conteúdo de clientes. As observações em host particular não são provas reproduzíveis pela CI e não demonstram economia causal.

## Casos de adoção

| Projeto e cenário | Observação | Resultado no modelo / limite |
| --- | --- | --- |
| ControlFinance, aplicativo para controle financeiro | Validações de subprocessos e QA Android em Windows variaram conforme a sessão; testes na máquina e no dispositivo tiveram de ser distinguidos. | A checagem do host e a classificação de falhas são relevantes para outros projetos. O teste do toolkit não demonstra funcionamento do emulador ou entrega do aplicativo. |
| EditoraTech, aplicativo editorial | Adoção exigiu rediscutir pendências de ambiente; ao preparar outro plano, era necessário preservar o histórico do primeiro. Alguns despachos ou comandos locais foram bloqueados. | [PR #9](https://github.com/erickcremona/IntegraTech/pull/9) melhorou retomada em pastas separadas, diagnóstico do revisor antes da reserva e orientação para feedback do projeto. Isso não prova revisão real no host original. |
| Adoção de um novo projeto (modelo) | Necessidade de reduzir perguntas, inventário na saída e repetição de validações quando a cópia continua igual. | [PR #2](https://github.com/erickcremona/IntegraTech/pull/2), [PR #3](https://github.com/erickcremona/IntegraTech/pull/3) e [PR #4](https://github.com/erickcremona/IntegraTech/pull/4) registram as melhorias; [PR #8](https://github.com/erickcremona/IntegraTech/pull/8) acrescenta checagem do plano antes do aceite. |

**O que sabemos:** as alterações acima foram integradas ao modelo, e a [validação da main no commit f9c627c](https://github.com/erickcremona/IntegraTech/actions/runs/50520909553) passou em Ubuntu 24.04 e Windows do runner. Não se trata de versão de produto, prova de uso autônomo, nem aprovação de isolamento da máquina de um desenvolvedor. Não há uma medição histórica comparável de duração, consumo ou retrabalho dos dois projetos; não estimamos esses valores.

## Como medir a próxima adoção

Use a tabela abaixo **opcionalmente**, uma vez por adoção, fora dos contratos obrigatórios. Aproveite IDs, horários, status e duração dos registros já existentes quando disponíveis. Não repita uma suíte nem execute um modelo para preencher a tabela. Tempo de espera pelo usuário, rede ou reparo de ambiente deve ser separado, quando observável. Registros locais são privados; só publique agregados sanitizados.

| Indicador | Como medir | Exemplo de preenchimento |
| --- | --- | --- |
| Escopo comparável | Versão do toolkit, provedor, SO e objetivo; novo/legado | `commit`, provedor e versão do SO |
| Tempo até intenção registrada | Diferença entre início e confirmação; distinguir tempo ativo de espera | não medido |
| Tempo até adoção materializada | Diferença entre início e adoção confirmada; anotar pré-requisitos | não medido |
| Tempo até primeiro checkpoint válido | Somente se houver `delivery_valid` e checkpoint observados | não medido |
| Verificações | Quantidade executada, reaproveitada com evidência atual, repetida e razão | não medido |
| Bloqueios e correções | Quantidade de ocorrências distintas, etapa e causa (modelo/ambiente/produto/inconclusivo) | não medido |
| Chamadas, saldo e custo | Dados reportados pelo provedor; registrar unidade e período | desconhecido se o provedor não informar |
| Resultado | Interrompido/adoção concluída/primeira fase entregue, e o que faltou | não executado |

O primeiro ensaio medido estabelece a linha de base. Compare duas execuções de escopo e condições equivalentes, com resultados e critérios de aceite iguais; se os ambientes, o provedor ou escopo mudarem, apresente separadamente. Não faça alegação percentual de redução com dados inexistentes. A análise de atritos pode usar [feedback sanitizado](../inicio/triagem-feedback-adocao.md), sem duplicar registro. Métrica não cria novos gates.

### Primeira amostra medida: somente intenção local

Ensaio executado em 22/12/2026, Linux cloud, Node v24.24.0, cópia descartável do modelo, base f9c627c com os ajustes de documentação deste incremento. Comandos CLI cronometrados com relógio monotônico, uma execução por etapa:

| Etapa | Tempo de parede | Resultado |
| --- | ---: | --- |
| Prévia `adoption-start --dry-run` | 154,0 ms | `planned`; não gravou a intenção |
| Registro `adoption-start` | 112,0 ms | `prepared_for_discovery` |
| Repetição com a mesma entrada | 146,8 ms | Mesmo status, bytes e data de modificação preservados |
| Retomada `onboarding` | 117,5 ms | `prepared_for_discovery`; identidade do modelo intacta |

Zero chamadas de modelo; custo de IA dessa execução inexistente. Exclui cópia/download, interação humana, pesquisa, aceites, materialização e primeiro checkpoint. Não é medição de adoção integral nem promessa de desempenho em outro host. Serve apenas de primeira referência para a etapa de entrada.

## Pendências e próximos passos

| Item | Situação em 22/12/2026 | Evidência para encerrar |
| --- | --- | --- |
| [PR #7 — esquema de parecer no Codex](https://github.com/erickcremona/IntegraTech/pull/7) | Rascunho, head c8cd304c; [CI do PR aprovado](https://github.com/erickcremona/IntegraTech/actions/runs/50369576750); sem parecer registrado | Ensaio autorizado com CLI real, pacote fictício, modo efetivo somente leitura, política de aprovação; revisão do candidato antes da integração |
| Ambiente Windows local | Pode apresentar limitações diferentes do runner CI | Evidências do host específico e do executor necessário; não enfraquecer proteções |
| Duração e custo da adoção | Linha de base ainda não medida | Uma adoção registrada com indicadores comparáveis; manter custo nulo/desconhecido se não estiver disponível |

Consulte o PR e o workflow para o estado vivo. Atualize este quadro quando houver evidência que mude a situação, sem inventar aprovações. [Capacidades e limites](../inicio/confiabilidade.md#matriz-de-capacidades).
