# Preparar contexto pesquisado e especialista de domínio

Nome e contexto iniciam a descoberta, sem criar o projeto. A fábrica pergunta somente o que falta: problema concreto, situação atual, públicos, resultados, critérios observáveis e escopo. Também investiga regras, dados, integrações, restrições e exclusões. Ausência legítima deve ser justificada; questões essenciais abertas bloqueiam. A CLI verifica estrutura e insuficiências conhecidas; o agente avalia se as respostas realmente permitem compreender o domínio.

## Pesquisa antes da criação

Use ferramentas de pesquisa da sessão para encontrar fontes primárias adequadas ao domínio: documentação oficial, normas/reguladores quando aplicáveis e entidades reconhecidas. Compare referências conflitantes, justifique autoridade, relevância e cobertura dos temas. Não envie contexto privado nas buscas. Preserve os fatos do usuário; separe achados, recomendações e hipóteses. Informação pública não define regras privadas da empresa.

Prepare em `.scratch/` o contexto conforme `business-context` e o levantamento conforme `domain-preparation`. O template em `fabrica/templates/domain-preparation.json` é propositalmente incompleto. O levantamento contém:

- `context_sha256`: hash normalizado exibido por `technology-check`.
- `assessment`: domínio, fluxo principal, perguntas críticas e dimensões `rules`, `data`, `integrations`, `constraints`, `out_of_scope`, cada uma com conclusão, origem e dúvidas.
- `sources`: id, URL HTTPS, título, entidade, autoridade, relevância, achados e indicação `required`.
- `synthesis`: tópicos/achados com `source_ids` e natureza `external_finding`, `recommendation` ou `hypothesis`.
- `coverage`: temas, justificativas e fontes; todas as fontes obrigatórias precisam de cobertura.
- Riscos, hipóteses e `action_plan`: fases ordenadas com dependências anteriores, objetivos, entregáveis, critérios de aceite, validações e riscos. A última fase tem id `coherence` e cobre otimização global.
- `capability_recommendations`: avaliação obrigatória e contextual de plugins, skills, agents e ferramentas. Cada categoria deve terminar em `recommend`, `evaluate`, `defer` ou `none`, com justificativa. Cada item liga a recomendação a campos do contexto, explica adequação, alternativas e riscos; opções externas para avaliar/recomendar precisam de fontes oficiais atuais com comprovantes. Capacidades internas de skill/agent são conferidas no catálogo do toolkit.

```powershell
npm run toolkit -- onboarding --name MeuProjeto --context-file .scratch/contexto.json
npm run toolkit -- technology-check --context-file .scratch/contexto.json
npm run toolkit -- research-diagnose --context-file .scratch/contexto.json --preparation-file .scratch/levantamento.json --offline
npm run toolkit -- research-collect --context-file .scratch/contexto.json --preparation-file .scratch/levantamento.json --output .scratch/pesquisa.json
npm run toolkit -- specialist-check --context-file .scratch/contexto.json --preparation-file .scratch/pesquisa.json
```

`research-collect` consulta efetivamente as URLs, sem sobrescrever o arquivo de entrada, e acrescenta comprovantes com URL final, data e SHA-256 do conteúdo recebido. Revise a síntese contra o conteúdo consultado: o download não comprova interpretação correta. Limites: 12 fontes, 2 MiB por resposta, 15 segundos por requisição e até três redirecionamentos. Requer `curl` e Node.js; DNS direto usa `node:dns` em Windows e Linux, valida todas as respostas IPv4 e fixa os IPs aprovados na conexão `curl --resolve`, mantendo o nome do domínio para SNI e validação TLS. A cada redirecionamento, URL, DNS e política de endereços são verificados novamente. A pré-checagem `dependencies` ou `adoption-preflight` informa essa limitação em `research_route` antes da coleta, sem expor valores do ambiente e sem testar DNS/TLS; ausência de proxy continua sem prova de acesso. Configuração de proxy (`HTTPS_PROXY`/`https_proxy` e `ALL_PROXY`/`all_proxy`) bloqueia a coleta: o toolkit não dispõe de adaptador que verifique a política de destinos públicos e a resolução DNS do proxy. Não há tentativa de contornar o proxy, inclusive via `NO_PROXY`. Use um executor autorizado com DNS e HTTPS direto ou obtenha uma rota de pesquisa verificável. Credenciais embutidas no proxy são rejeitadas sem expor a URL. O curl ignora sua configuração automática e a expansão de URLs. Não há fallback offline nem desativação de TLS.

Antes de acessar a internet, **confira a preparação com `research-diagnose --offline`**: verifica contexto, contrato, URLs e coerência das recomendações existentes, sem rede nem escrita. Se a coleta falhar, execute `research-diagnose` com os mesmos arquivos, sem `--offline`. O diagnóstico tenta todas as fontes selecionadas, aponta indisponíveis e as que mudaram em relação a recibos fornecidos, sem expor conteúdo, caminho ou query da resposta; não grava nem substitui comprovantes. Uma fonte acessível não significa que o levantamento foi aprovado. Corrija a fonte ou a preparação, depois faça a coleta e revalidação formais. A coleta também confere a estrutura das recomendações presentes antes de acessar as fontes.

Falha em fonte obrigatória ou usada na síntese/cobertura bloqueia. Fonte opcional não utilizada pode ficar sem evidência. Se uma referência necessária estiver indisponível, retome após restaurar acesso ou selecione outra fonte adequada e revise o levantamento. Não preencha comprovantes manualmente nem cite memória como consulta. A CLI reconsulta as fontes ao materializar e compara URL final e SHA-256. Se o conteúdo variar, a mensagem identifica fonte e domínio; substitua-a por uma publicação oficial equivalente, revise os achados e referências da síntese/cobertura, depois execute `research-collect` novamente para gerar um novo comprovante antes de tentar a materialização. A evidência local é auditável, mas não constitui assinatura de terceiro nem prova de autoria humana.

## Criação e adoção

Inclua também na preparação, como fontes obrigatórias com cobertura e comprovantes, todas as URLs técnicas usadas pela opção selecionada. Declarar `consulted` apenas na decisão não libera criação. Prepare também a decisão tecnológica aprovada conforme [decisao-tecnologica.md](decisao-tecnologica.md). Ela deve usar o mesmo contexto consolidado. Se a pesquisa revelar lacunas essenciais, volte às perguntas antes de gerar.

```powershell
npm run toolkit -- create-project --name MeuProjeto --target DESTINO --context-file .scratch/contexto.json --preparation-file .scratch/pesquisa.json --technology-file .scratch/tecnologia.json --provider all --dry-run
npm run toolkit -- create-project --name MeuProjeto --target DESTINO --context-file .scratch/contexto.json --preparation-file .scratch/pesquisa.json --technology-file .scratch/tecnologia.json --provider all
```

Na cópia própria do usuário, `adopt-project` aceita os mesmos documentos e protege o modelo canônico e alterações locais. `--presentation` é uma conferência opcional da decisão, nunca uma dispensa de contexto, pesquisa ou aprovação. Não há parâmetro de bypass, inclusive no dry-run. Falha de acesso impede materialização.

A geração cria a skill `<slug>-especialista-dominio` no núcleo da fábrica e nos provedores selecionados, além de `references/domain-preparation.json`, `references/domain-specialist.json` e `references/capability-recommendations.md`. A adoção/criação retorna o relatório de recomendações e exige sua apresentação antes de qualquer trabalho de produto. Sugestões não instalam, conectam nem aprovam ferramentas; cada decisão segue seu aceite e autorização próprios. O estado é `workflow_status: materialized`: ainda falta a revisão global. Não há herança do especialista ou contexto de outro projeto.

## Consulta antes de cada desenho

Em projeto real, execute `specialist-status`, leia a skill indicada e seus documentos. `precheck --phase design` exige contexto estruturado, escopo definido e especialista íntegro. Para cada funcionalidade/desenho, registre `domain-consultation` com `feature_id`, os hashes atuais `context_sha256`, `preparation_sha256`, `skill_sha256`, achados relevantes e impactos no domínio.

```powershell
npm run toolkit -- specialist-status
npm run toolkit -- precheck --phase design
npm run toolkit -- consultation-record --file .scratch/consulta.json
npm run toolkit -- consultation-check --file references/domain-consultations/registro-v1.json
```

O registro não pode sobrescrever outro; use um novo id para uma nova versão do desenho. O plano `business-plan` inclui `consultation_paths`. Cada fase funcional deve ter um registro cujo `feature_id` corresponda ao id da fase. `precheck business` verifica esses vínculos e preserva os gates de plano e aprovação. Hashes comprovam consistência, não leitura ou qualidade do raciocínio. O agente deve efetivamente consultar a skill.

Qualquer mudança no contexto normalizado exige rever pesquisa, atualizar hashes/decisão e regenerar a skill antes do novo desenho. Enquanto o contexto for o mesmo, consultas de desenho usam a pesquisa persistida e íntegra, sem exigir conexão a cada leitura.

## Projeto existente e atualização

Sem especialista, discovery/toolkit continuam disponíveis; design/business ficam bloqueados. Prepare o contexto completo no caminho indicado pelo estado, realize pesquisa atual e execute:

```powershell
npm run toolkit -- specialist-prepare --preparation-file .scratch/pesquisa.json
```

O comando reconsulta as fontes, preserva identidade e recusa sobrescrever skills/adaptadores alterados localmente. Resolve-se o conflito como manutenção explícita, sem apagar o trabalho do usuário. A operação registra backups e journal em `.scratch/adoptions/domain-*` e tenta restauração segura em caso de falha. Em interrupção abrupta, use `restore-adoption --journal .scratch/adoptions/domain-ID/journal.json` após revisar a situação. A recuperação recusa descartar edições concorrentes; resolva o conflito preservando o trabalho local antes de retomar. Não execute preparações simultâneas.

## Otimização final do projeto inteiro

Consulte o especialista e revise estrutura, código, testes, dependências, configuração, documentação, skills e coerência com contexto/decisões aprovados. Corrija referências antigas e contradições, simplifique componentes sem justificativa e execute as validações. Não faça refatorações artificiais, não invente ganhos de desempenho e preserve arquivos locais. Mudanças funcionais e operações destrutivas mantêm seus gates de aprovação.

Prepare um relatório `domain-coherence` em `.scratch/`, com hashes do especialista e `snapshot_sha256`, avaliações das oito áreas (`structure`, `code`, `tests`, `dependencies`, `configuration`, `documentation`, `skills`, `context`), ajustes com caminho/justificativa e pendências com `blocking`. Use os contratos como referência; nenhuma pendência bloqueadora ou avaliação reprovada libera conclusão.

```powershell
npm run toolkit -- coherence-snapshot
npm run toolkit -- coherence-run
npm run toolkit -- coherence-check --report-file .scratch/coerencia.json
npm run toolkit -- coherence-status
```

`coherence-run` executa as verificações do toolkit (`npm test` e `npm run check`) e registra códigos de saída e hashes das saídas em `references/domain-validation.json`. A validação específica da tecnologia escolhida deve seguir o plano aprovado e suas evidências; a coerência do toolkit não presume ferramentas de produto. Em caso de falha, rode o comando informado individualmente para diagnóstico. `coherence-check` exige relatório atual e comandos aprovados sobre o mesmo inventário e só então registra `workflow_status: completed`. Uma alteração em arquivo ou adição de arquivo invalida a avaliação anterior. Não depender apenas do campo de estado; use `coherence-status` para conferir a conclusão atual.

O inventário inclui arquivos do projeto e adaptadores; exclui Git, `.scratch`, dependências instaladas, caches/builds, evidências geradas, credenciais e os próprios relatórios de validação/coerência. Links simbólicos e inventários acima de 128 MiB/10 mil arquivos bloqueiam. A leitura dos arquivos pode revelar novos ajustes necessários: materialização física não significa fluxo concluído. Se uma etapa falhar, mantenha o projeto e retome da pendência, sem readotar nem sobrescrever alterações locais.

### Pesquisa de tecnologia separada quando necessário

Preserve a preparação do especialista e as consultas já válidas do mesmo contexto. Se a seleção de tecnologia/interface precisar de documentação adicional, use o fluxo de [pesquisa técnica suplementar](decisao-tecnologica.md#pesquisa-técnica-suplementar-sem-perder-a-pesquisa-de-negócio). O limite de 12 fontes de domínio não precisa ser disputado com as fontes técnicas, que têm limite independente de 12 e comprovação própria. A inclusão somente técnica não exige regenerar o especialista nem repetir consultas funcionais válidas; quando o contexto de negócio ou pesquisa de domínio mudar, todos os gates de domínio existentes continuam aplicáveis. A criação/adoção mantém a revalidação do domínio existente. Não copie recibos de um contexto ou decisão para outro.
