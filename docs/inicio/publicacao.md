# Da solução criada à distribuição

Durante a descoberta, assim que o formato de entrega estiver suficientemente claro e antes do aceite do plano de implementação, a fábrica deve iniciar a orientação com release-engineer (rota release/deployment e skill planejatech-publicacao). Isso começa com perguntas e planejamento, não com publicação: formato da aplicação, público, ambientes, custos, disponibilidade, dados e responsáveis pela operação. O agente acompanha essas decisões durante o desenvolvimento e atualiza o plano de publicação e a documentação.

Use a [estratégia e pré-checagem antecipada](planejamento-entrega.md) para identificar decisões, custos, permissões e capacidades antes de comprometer o plano. Itens futuros não bloqueiam a descoberta; mantenha-os como pendências do estágio aplicável. A proposta deve comparar destinos adequados à stack e às restrições do produto, com fontes oficiais consultadas, datas, custos e limites. Cloud, contêiner, orquestrador e loja não são escolhas automáticas. O agente pode preparar configurações/pipelines específicos quando houver contexto e autorização. Não existem adaptadores automáticos de cloud/lojas neste incremento; a automação existente distribui um artefato para um arquivo local aprovado. Não equivale a iniciar aplicação ou comprovar acesso público.

## Prontidão por versão e ambiente

Uma tarefa concluída não significa produto pronto. release-check combina gates do núcleo e registros operacionais:

| Critério | Base de avaliação |
|---|---|
| version_binding | Hashes atuais do fonte, contexto, identidade e vínculo externo |
| approved_scope | Plano SDD aprovado, suas tarefas concluídas e checkpoints consistentes |
| delivery | Entrega válida de uma tarefa desse plano para o código atual |
| artifact | Arquivo existente na gestão, não vazio, até 256 MiB, com hash correspondente |
| target | Ambiente, destino, justificativa e registros de pesquisa adequados |
| functional_acceptance | Aceite dos fluxos críticos e critérios do produto |
| build_provenance | Evidência de que o artefato foi produzido a partir da versão avaliada |
| configuration | Configuração por ambiente e tratamento de segredos |
| security_operations | Pendências de segurança e controles operacionais inspecionados |
| observability | Logs, métricas/alertas e verificações pós-publicação pertinentes |
| rollback | Recuperação, compatibilidade, migração/backup quando houver dados |
| distribution | Procedimento de instalação/publicação e documentação do operador |
| staging_validation | Recibo de homologação validado, da mesma versão/artefato e candidato SDD, em destino distinto, adicional para produção |

A métrica é critérios atendidos/obrigatórios; não há média que compense bloqueio. Estados: preparing, ready_for_staging e ready_for_production. A prontidão sempre se refere ao manifesto e ao ambiente indicado, não a qualquer destino. Pronto para homologação não aprova produção. Registros operacionais exigem referência textual sanitizada, hash, responsável, data e vínculo à versão; não autenticam o responsável nem comprovam automaticamente saúde, segurança ou funcionamento do ambiente. O núcleo verifica consistência e evidências do loop; o responsável precisa conferir a suficiência das evidências de produto/operação. Não tratar um arquivo preenchido como certificação.

Alterações de código/contexto/identidade/vínculo invalidam a avaliação. Alterações de artefato/destino/estágio exigem novas evidências operacionais e novo aceite de publicação. Ausência de perfil de teste, executor isolado ou executor UI compatível continua bloqueando entrega; release-check não contorna esses limites. Planos legados precisam de migração SDD para estes gates.

## Preparação pelo agente

Use em um produto real; o repositório modelo permanece protegido:

```powershell
npm run toolkit -- route --category release
npm run toolkit -- release-init --id v1
npm run toolkit -- release-check --id v1 --stage staging
```

Em sistema externo, acrescente --project ID; a gestão recebe o manifesto e as evidências, o fonte permanece na origem. O agente inicia um rascunho em qa-artifacts/releases/v1/plan.json, ignorado pelo Git. Essa área contém contexto operacional e caminhos locais: preserve backup apropriado e não publique seus registros indiscriminadamente. Inicialização não constrói o artefato nem fabrica evidências. Para planejar cedo, use a estratégia separada com `release-preflight`, não um manifesto de versão antes de fechar o candidato. Um rascunho de versão iniciado cedo pode ficar obsoleto durante desenvolvimento; prepare nova versão/ID sem transferir aprovações silenciosamente.

No manifesto, o agente preenche:

- run_id: ID de uma tarefa SDD com entrega válida para o código atual; todas as tarefas do plano precisam ter checkpoints concluídos.
- artifact: caminho relativo na gestão sob qa-artifacts/ e sha256 do arquivo real.
- target: kind (manual ou local-artifact), environment (staging ou production), destination, rationale e research com url HTTPS, accessed_at (YYYY-MM-DD) e finding. São registros de consulta do agente, não consultas executadas pelo comando.
- criteria: os itens operacionais da tabela, com status passed somente após inspeção real da evidência. Para produção, `staging_validation` é derivado do registro de validação anterior, não de uma declaração livre de aprovação.

Após definir os campos de versão/artefato/destino, release-check fornece evidence_binding_sha256. Cada item operacional deve ter a forma:

```json
{
  "status": "passed",
  "release_binding_sha256": "HASH_RETORNADO_POR_RELEASE_CHECK",
  "verified_by": "RESPONSAVEL_REAL",
  "verified_at": "DATA_UTC_DA_VERIFICACAO",
  "statement": "CONCLUSAO_FUNDAMENTADA_NA_EVIDENCIA",
  "evidence_path": "qa-artifacts/relatorio-inspecionado.md",
  "evidence_sha256": "HASH_DOS_BYTES_DO_RELATORIO"
}
```

Esses valores são exemplos de campos, não evidência pronta. O agente registra os fatos e hashes; não pede ao usuário para escrever JSON. Trocar metadados de versão/artefato/destino muda o vínculo e exige reavaliação dos itens. Como os registros são locais, o campo de hash não autentica quem o preencheu. Itens obrigatórios não aceitam not_applicable para liberar a versão; explique como o critério foi atendido no contexto (exemplo: recuperação por restauração do artefato anterior quando não há banco).

## Automação disponível e autorização

O executor local copia os bytes do artefato (limite fixo de 256 MiB) para um arquivo absoluto em pasta já existente e confiável, fora do fonte, da gestão e da instalação do toolkit. Confere SHA-256 em blocos e só promove a cópia validada, sem sobrescrever, por operação atômica de link físico. A origem precisa ser arquivo regular sem links físicos adicionais, e os caminhos de origem e destino são verificados contra links/junctions. Se o sistema de arquivos não permitir esse mecanismo, bloqueia, sem fallback que enfraqueça a proteção. Não é garantia de isolamento contra processos privilegiados que alterem ancestrais ou arquivos concorrentemente. Não cria infraestrutura, descompacta/instala pacotes, executa shell, altera permissões, ativa serviços ou executa migrações. Para esses efeitos, o agente prepara orientação contextual e solicita autorização e capacidades específicas; não simula um deploy bem-sucedido.

Com target.kind=local-artifact e prontidão para o ambiente:

```powershell
npm run toolkit -- release-deploy --id v1 --stage staging --dry-run
```

A simulação mostra o destino e não escreve nele. Para a ação real, o responsável precisa aprovar efetivamente a versão, o destino e o estágio apresentados. O agente registra esse aceite com o modelo fabrica/templates/release-approval.json: kind=release_deploy, decision=approved, stage, manifest_sha256 retornado após finalizar os critérios, approved_by, approved_at UTC, source_reference e source_reference_sha256 do registro humano na gestão. Não criar esse registro como se o usuário tivesse aprovado. JSON de aceite não concede permissão do sistema operacional ou do provedor.

```powershell
npm run toolkit -- release-deploy --id v1 --stage staging --approval-file CAMINHO_DO_ACEITE
```

O comando reavalia prontidão e hashes, verifica o aceite, reserva lock e escreve recibo antes de copiar. O destino nunca é sobrescrito; repetir uma distribuição existente é recusado. Um recibo prepared após interrupção exige reconciliação com o destino antes de qualquer nova tentativa. Não apague locks/recibos para contornar essa revisão. O recibo de preparação (schema 3) guarda o manifesto e os critérios daquela versão, preservando o histórico mesmo quando o rascunho local for editado depois. Não é sobrescrito pela conclusão: um registro separado `resolution-UUID.json` registra a distribuição confirmada, vinculado ao hash do recibo original. Recibos legados schema 2 distribuídos permanecem válidos somente quando todos os vínculos e provas conferem; um estado isolado não basta. Os hashes se referem aos bytes exatos, inclusive BOM UTF-8 se presente. Se um vínculo legado usava hash de texto sem BOM e não conferir com os bytes, preserve o histórico e prepare uma nova versão com evidências e aceites novos.

O resultado distributed significa apenas bytes distribuídos. application_health=not_observed informa que o aplicativo não foi verificado no destino. O agente deve orientar smoke tests, logs/métricas, funcionamento dos fluxos críticos e rollback; só declarar aplicação acessível após observação real.

## Recuperar uma tentativa interrompida sem repetir a publicação

O agente identifica o recibo preparado da tentativa anterior e explica ao responsável que ainda não sabe se a cópia ocorreu. **Não tente publicar novamente nem apague o recibo.** Se houver `deploy.lock`, verifique primeiro se o processo registrado ainda está em execução no host correto; só após confirmação de que se encerrou e que não existe outro operador atuando, preserve o registro do lock na área privada de evidências e remova apenas o marcador órfão. O comando não remove locks automaticamente.

Com o lock ausente, o agente executa a checagem local somente leitura:

```powershell
npm run toolkit -- release-reconcile --id v1 --receipt-file qa-artifacts/releases/v1/distribution-UUID.json --dry-run
```

Um destino ausente, em pasta existente e conferida, resulta na proposta `cancelled`; um arquivo íntegro exatamente igual ao artefato esperado resulta em `distributed`. Se houver arquivo com conteúdo divergente, caminho inseguro, link ou recibo incompleto, pare e preserve tudo. A verificação não executa o programa nem restaura uma versão.

Após observar e conferir o resultado, o agente registra uma evidência privada sanitizada, JSON sob `qa-artifacts/`, contendo `status: passed`, `decision` (cancelled ou distributed conforme o resultado), `release_id`, `receipt_path`, `receipt_sha256` (retornado na checagem), `verified_by`, `verified_at` UTC, `statement` e `evidence_path`/`evidence_sha256` do relatório observado. Não invente o responsável nem o resultado. Explique a decisão ao responsável antes de registrar:

```powershell
npm run toolkit -- release-reconcile --id v1 --receipt-file qa-artifacts/releases/v1/distribution-UUID.json --evidence-file qa-artifacts/reconciliacao-v1.json
```

O comando reserva o mesmo lock da distribuição, revalida recibo, aceite e destino, e registra uma resolução exclusiva. Não copia, altera ou remove o arquivo de destino, nem sobrescreve o recibo. Uma resolução de distribuição confirma somente os bytes observados, não saúde do aplicativo; prossiga com testes e `release-validate`. Um cancelamento confirmado permite uma nova tentativa somente após novo aceite de publicação posterior à resolução. A ausência ou divergência do registro de resolução mantém a versão bloqueada; não fabrique nem edite registros para contornar o bloqueio.

## Validar a versão no destino

Depois da distribuição, o agente deve confirmar que a versão observada é a mesma que foi preparada. Não confundir pronto para homologação, arquivo distribuído, homologação validada, pronto para produção e produção observada. Peça ao usuário somente a interação que a sessão não consegue executar; descreva o teste em linguagem comum.

Use o modelo `fabrica/templates/release-validation.json` na área privada de evidências. Registre a versão e o stage (`staging` ou `production`), SHA-256 do manifesto, SHA-256 do artefato, destino, data UTC, responsável, declaração e o caminho/hash do relatório textual sanitizado efetivamente inspecionado. Para distribuição local forneça `receipt_path` relativo ao recibo de distribuição daquela versão (somente o diretório de release). O agente verifica o arquivo distribuído e as evidências posteriores ao recibo.

O objeto `checks` reúne quatro provas:
- `smoke_tests`: inicia/abre ou responde conforme o formato, no ambiente previsto.
- `critical_flows`: os fluxos essenciais do produto funcionam.
- `observability`: logs, métricas/alertas, ou verificação local de falha apropriada ao produto.
- `rollback`: procedimento de recuperação/atualização da versão e dados quando aplicável.

Cada prova exige status, declaração, caminho e SHA-256 de relatório textual inspecionado. Os dois primeiros precisam de `passed`; os outros admitem `not_applicable` somente com justificativa e evidência contextual. Falha, ausência ou prova divergente impede registrar validação. É possível referenciar o mesmo relatório com declarações específicas. Nenhuma entrada do template é prova por si só.

```powershell
npm run toolkit -- release-validate --id v1 --stage staging --evidence-file qa-artifacts/v1-validacao-staging.json
npm run toolkit -- release-check --id v1 --stage staging
```

Para destino manual (cloud, loja, serviço), o toolkit **não executa publicação**. Use o procedimento autorizado do destino e prepare registro de observação com aceite efetivo específico incorporado em `approval` no documento de evidência. Não forneça recibo local fictício. O resultado diz `manual_attestation`: é um registro local da observação, não execução do serviço comprovada pelo toolkit nem autenticação do responsável.

O registro da validação é imutável por etapa e guarda snapshot do manifesto, vínculos, prova e recibo quando aplicável. Nos recibos com resolução separada, o vínculo de distribuição combina os hashes exatos da preparação e da resolução; os dois registros devem permanecer intactos. O retorno de release-validate inclui `validation_sha256` dos bytes do registro de validação. Informe JSON de evidência relativo sob `qa-artifacts/`. O resultado de `release-check` informa `post_deploy_validation.status` (`pending` ou `validated`) e `distribution` (`not_confirmed`, `distributed` ou `manual_attestation`). Registro de operador não certifica saúde contínua.

## Promover para produção

Após homologação validada, prepare o manifesto da **mesma release, mesmo candidato, mesma identidade/contexto/fonte e mesmo artefato** em destino de produção distinto. Não reescreva o recibo de homologação. No manifesto de produção, registre `staging_validation_sha256` igual ao `validation_sha256` devolvido ao concluir a homologação. O hash faz parte do manifesto e do vínculo do novo aceite; trocar o registro depois não mantém a mesma aprovação. Trocar destino/etapa exige rever critérios operacionais vinculados e obter novo aceite para o manifesto de produção.

`release-check --id v1 --stage production` verifica o vínculo da homologação e os demais gates. Recibos antigos sem o vínculo formal permanecem históricos, mas não liberam produção: prepare uma nova identificação de release e observe homologação no novo fluxo. Mudança de código/artefato também exige nova avaliação e homologação, sem copiar aceites anteriores.

Execute a publicação autorizada conforme capacidade do destino, depois `release-validate --id v1 --stage production --evidence-file qa-artifacts/v1-validacao-production.json`. Se algo falhar, informe o problema, interrompa a promoção e avalie a recuperação. Não repita publicação se o recibo ficou `prepared`; preserve-o para reconciliação do estado real, mesmo que o lock já não exista. Não declare produção verificada sem a prova do destino. Revise o roteiro de operação após a validação: como detectar erros, responsável por suporte, atualizar e recuperar, custos recorrentes e dados/backup conforme o contexto.

O [painel `product-status`](primeiro-projeto.md#4-chegue-à-publicação-e-operação) resume o próximo passo, sem criar autorização nem executar testes por conta própria.

README, runbook e próximos passos devem acompanhar a evolução. Push, deploy remoto, publicação em lojas, DNS, banco irreversível e criação de infraestrutura continuam sujeitos a autorização aplicável. Veja [fluxo](fluxo-toolkit.md), [SDD](sdd.md) e [confiabilidade](confiabilidade.md).
