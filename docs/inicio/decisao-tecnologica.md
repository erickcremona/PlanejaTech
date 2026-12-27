# Escolher tecnologias pelo contexto

O nome identifica o projeto; o problema não determina sozinho a stack. Antes de materializar a cópia, a fábrica entende o contexto, pesquisa alternativas e apresenta uma decisão técnica. O modelo não contém uma aplicação de produto que sirva de exemplo ou preferência.

## Descoberta e pesquisa na sessão

O CTO aproveita os fatos já informados e pergunta somente o que muda a escolha: usuários, interação (web/mobile/CLI), execução contínua ou pontual, dados, integrações, segurança, disponibilidade, escala, orçamento e ambiente de operação. Registre experiência da equipe e restrições tecnológicas em `constraints`, resultados em `desired_outcomes` e dúvidas em `open_questions` do contexto. Não transforme dados ausentes em requisitos presumidos.

Use as ferramentas externas disponíveis na sessão para consultar documentação oficial, ciclo de suporte, compatibilidade e limites das alternativas relevantes. Avalie custo de desenvolvimento/operação, manutenção e familiaridade da equipe; popularidade isolada não é critério suficiente. As consultas não devem enviar o contexto privado do negócio a buscadores. Prefira perguntas técnicas genéricas. Não instale ferramentas nem solicite credenciais só para preencher um registro.

Registre em cada fonte URL HTTPS, data UTC real (`YYYY-MM-DD`), `status: consulted|unavailable` e achados ou motivo da indisponibilidade. Uma URL citada de memória não é consulta realizada. Falta de acesso deve ficar explícita; a escolha não pode ser aplicada sem pelo menos uma fonte consultada vinculada à opção selecionada. Mesmo essa verificação é estrutural: não prova que um agente acessou ou interpretou corretamente a fonte.

## Decisão rastreável

Prepare os arquivos de trabalho em `.scratch/`, fora do Git. A cópia do modelo em `tools/PlanejaTech.IA.Toolkit/fabrica/templates/technology-decision.json` é um esqueleto inválido até ser preenchido. Use o contrato `technology-decision`:

- `context_sha256`: hash do contexto normalizado, obtido com o comando abaixo. Não use `hash --file`: este calcula bytes, enquanto o vínculo tecnológico normaliza os campos do contexto.
- `drivers`: requisitos e restrições que orientam a escolha.
- `options`: alternativas com `id`, `stack`, apresentação contextual opcional, `technologies`, `rationale`, `consequences` e `source_urls`. Registre alternativas plausíveis; quando só houver uma, justifique a restrição.
- `required_tools` por alternativa: lista de ferramentas locais indispensáveis para a adoção, com `id`, `minimum_version` (versão numérica como 1.2.3) e `reason`. A opção selecionada deve declarar a lista (vazia somente com justificativa contextual). O agente verifica a versão, pede autorização para instalar somente as ferramentas faltantes dessa opção e revalida; a criação/adoção bloqueia se algum requisito não estiver pronto. Consulte [etapa zero](preparar-ambiente.md).
- `selected_option`: id escolhido; registre também por que componentes como worker, banco ou fila ficaram fora.
- `research`: fontes e resultados de consulta.
- `validation`: como demonstrar que a proposta funciona.
- `approval`: `status: proposed` e `source_reference: null` até haver aceite humano efetivo. Após o aceite, use `approved` e a referência de um arquivo local sanitizado com a evidência. Não fabrique aprovação.

```powershell
npm run toolkit -- technology-check --context-file .scratch/contexto-inicial.json
npm run toolkit -- technology-check --context-file .scratch/contexto-inicial.json --decision-file .scratch/decisao-tecnologica.json
```

O segundo comando verifica estrutura, hash, URLs/datas e referência de aceite. A consulta é realizada pelo agente na sessão; o CLI não contém um buscador nem um seletor de stack por palavras-chave.

## Recomendação e geração têm capacidades diferentes

Recomendações podem abranger qualquer tecnologia justificada. O toolkit não gera código de produto. Ele preserva a tecnologia aprovada nos registros e verifica, antes de criar/adotar, as ferramentas indispensáveis declaradas em `required_tools` para a opção escolhida. O campo `technologies` explica a recomendação e não instala pacotes. Após a aprovação do plano, confirme as demais ferramentas necessárias para implementar e validar a opção selecionada.

Apresentação é texto contextual opcional, não um catálogo de hosts. Ausência de apresentação não impede a decisão. Não substitua a stack aprovada por outra para satisfazer um gerador; a ausência de ferramenta específica deve ficar explícita no plano de implementação e validação. A recomendação é responsabilidade dos especialistas competentes na adoção, com pesquisa e análise do contexto. O usuário recebe uma recomendação justificada e aprova a decisão; não precisa escolher linguagem ou framework por conta própria.

Escolha componentes e ciclos de execução apenas quando os requisitos os justificarem. UI, banco, autenticação, mensageria e implantação são decisões separadas, não dependências obrigatórias do toolkit.

## Interface independente do backend

Se o contexto exigir interface, registre a propriedade estruturada `interface` na alternativa aprovada: raízes de código da UI, plataforma, framework/versão exata, renderização, biblioteca de componentes, estilos/design system, dispositivos, acessibilidade, validações e URLs consultadas. As fontes também devem integrar source_urls da alternativa e a preparação pesquisada. O agente prepara os dados; não exigir JSON manual do usuário. Ausência ou none não infere UI a partir de API ou technologies. Criação/adoção preparam a especialização após aceite técnico, sem instalar frontend. Consulte [interfaces](interfaces.md) para perfis, gerador React/Vite, bloqueios e validação.

## Materialização e limpeza

Na cópia do desenvolvedor:

```powershell
npm run toolkit -- adopt-project --name MeuProjeto --context-file .scratch/contexto-inicial.json --preparation-file .scratch/pesquisa.json --technology-file .scratch/decisao-tecnologica.json --architecture-file .scratch/arquitetura.json --dry-run
npm run toolkit -- adopt-project --name MeuProjeto --context-file .scratch/contexto-inicial.json --preparation-file .scratch/pesquisa.json --technology-file .scratch/decisao-tecnologica.json --architecture-file .scratch/arquitetura.json
```

A decisão aprovada e seu aceite são preservados em `references/technology-decision.json` e `references/technology-approval.md`; o estado aponta para a decisão. O contexto não pode mudar sem reavaliá-la. O precheck business verifica esse vínculo, além dos gates funcionais existentes.

A transação remove/substitui somente arquivos controlados do modelo e atualiza a identidade e os registros do produto. Não gera solução, código ou testes de ciclo de vida específicos da stack. Qualquer arquivo controlado modificado bloqueia a operação antes de escrever. Arquivos pessoais, remotos e arquivos desconhecidos permanecem; o journal permite recuperação. Diretórios que ficaram vazios após a remoção dos arquivos controlados são retirados. Não reaplique adoção a um projeto real; evolução posterior é uma tarefa explícita com preservação do trabalho existente.

Para gerar em outra pasta vazia, use `create-project --name MeuProjeto --target DESTINO --context-file .scratch/contexto-inicial.json --preparation-file .scratch/pesquisa.json --technology-file .scratch/decisao-tecnologica.json --architecture-file .scratch/arquitetura.json`; referências de aceite são resolvidas na raiz do modelo que executa o comando. Projetos descendentes não herdam contexto, decisão nem aceite do projeto anterior.

Não há opção `--presentation`; eventual descrição de apresentação é contextual e livre. Isso não dispensa contexto completo, pesquisa externa verificada ou aprovação. Se a consulta estiver bloqueada, a criação e adoção ficam bloqueadas até conseguir acesso. Prepare o especialista e conclua a otimização global conforme [especialista-dominio.md](especialista-dominio.md).

## Referências do desenho

Consultadas em 2026-11-07 pelos repositórios públicos das fontes:

- [Google Engineering Practices — Complexity](https://github.com/google/eng-practices/blob/master/review/reviewer/looking-for.md#complexity): resolver a necessidade atual e evitar generalização especulativa.
- [Microsoft / Steve Smith — escolha de aplicações web](https://github.com/dotnet/docs/blob/main/docs/architecture/modern-web-apps-azure/choose-between-traditional-web-and-single-page-apps.md): requisitos, experiência da equipe e complexidade são critérios de escolha. É uma referência de critérios, não uma matriz atual de versões de frameworks.
- [Microsoft — Worker Services](https://github.com/dotnet/docs/blob/main/docs/core/extensions/workers.md): casos de processamento em segundo plano e alternativa sem Worker para execução curta.
- [Backstage — Software Templates](https://github.com/backstage/backstage/blob/master/docs/features/software-templates/index.md): modelos parametrizados com revisão antes de execução.
- [MADR — template](https://github.com/adr/madr/blob/develop/template/adr-template.md): contexto, critérios, alternativas, consequências e confirmação de decisões.

Essas fontes sustentam o fluxo da fábrica; cada projeto exige pesquisa própria das tecnologias candidatas. Não copie estas referências como evidência automática de uma nova decisão.


Consulte [arquitetura contextual](arquitetura-contextual.md) para escolher o menor perfil adequado, registrar decisão/aceite e reavaliar evolução. Criação/adoção exigem `--architecture-file PATH`; planos SDD de produtos com arquitetura gerenciada exigem `architecture_sha256`. Migrações dependem de aprovação, fases, compatibilidade, recuperação e entrega validada antes de distribuição.

## Inventário nativo P0: validação estática de evidência selada

Quando uma decisão exige ferramenta nativa ainda não contemplada no diagnóstico usual, o agente pode, **sob autorização específica**, validar evidência previamente obtida e entregue por um canal local controlado. Não é necessário ao projeto que não usa essas ferramentas. Os novos comandos não coletam arquivos, não resolvem caminhos, não procuram executáveis no PATH, não executam programas e não baixam/instalam nada. Não há adaptador físico Windows qualificado: a validação de atomicidade por handle, ACL, reparse points, hardlinks e mudança concorrente permanece `not_verified`. Não confundir inventário com `technology-check`, build, validação de produto, licenciamento ou liberação de fase. O catálogo de sondagens e os gates de adoção permanecem intactos.

- `native-inventory-pe --sha256 HASH`: recebe bytes PE exatos via stdin, 128 MiB máximo, cinco segundos para leitura; o hash esperado é obtido independentemente da evidência. Extrai somente máquina x86/x64/arm64 e quatro números de FileVersion/ProductVersion do recurso fixo VS_FIXEDFILEINFO, sem carregar ou executar PE, nem ler strings de fabricante. Sem recurso a versão é `version_unverified`; versão ambígua (por exemplo múltiplos nomes/idiomas ou ponteiros filhos repetidos ou regiões mínimas sobrepostas), raiz com recursos nomeados (layout conservadoramente não suportado), desalinhamento, truncamento ou formato não suportado bloqueia. O parser reserva regiões mínimas dos filhos encontrados e verifica sobreposições com os diretórios e dados efetivamente percorridos; não percorre subárvores de outros tipos de recursos nem valida o PE inteiro. Os campos fixos numéricos são controlados por quem produziu o PE e podem ser forjados. Não verifica origem, autenticidade, assinatura nem disponibilidade de execução. A evidência PE não vincula automaticamente o arquivo ao host ou ao pacote.
- `native-inventory-check --manifest-sha256 HASH --context-sha256 HASH --decision-sha256 HASH --requirements-sha256 HASH`: recebe somente JSON UTF-8 compacto pelo stdin (JSON.stringify, uma quebra LF final opcional, sem BOM ou campos duplicados); hash dos bytes exatos, inclusive eventual LF. Os três hashes de contexto normalizado, decisão e requisitos esperados devem ser fornecidos por canal independente da entrada; correspondência não autentica origem, aprovação nem evita replay de bytes idênticos. O comando não lê documentos do projeto, não revisa aceites e não atualiza estado, cache, lock, grafo, produto ou registros de autorização.
- Nenhum argumento de caminho, comando, URL, shell, root físico, configuração de coleta ou script é permitido. Entradas externas jamais são instruções de execução. Nenhum dado bruto, banner, caminho privado ou conteúdo PE aparece na saída. Controle da origem e do pipe pertence ao operador/agente autorizado; não peça ao usuário que digite JSON ou manipule arquivos. Sem coleta independente comprovada, mantenha indisponível a alegação de inventário real do dispositivo.

Contrato fechado v1 do manifesto (validação semântica na API pura `scripts/lib/native-inventory.mjs`):

- Raiz: **somente** `schema_version:1`, `profile_id:"native-tool-inventory-pe-v1"`, `context_sha256`, `decision_sha256`, `requirements_sha256`, `host`, `target`, `entries`. Hashes SHA256 hex minúsculas de 64 caracteres. Host e target são objetos de somente `os:"windows"` e `arch:"x86"|"x64"|"arm64"`. São declarações ligadas ao contexto, não identificação física. 256 KiB por manifesto, 1–40 entradas, máximo 8 por ferramenta, IDs lógicos únicos e total declarado de bytes PE ≤512 MiB.
- Cada entrada exige exatamente `tool_id`, `root_id`, `candidate_logical_id`, `status` e o campo de versão correspondente. Todas as versões são 2–4 segmentos de 1–5 algarismos, sem canais, comparação ou inferência de equivalência:

| tool_id | root_id (lógico) | campo de versão | candidate_logical_id derivado |
|---|---|---|---|
| msvc-cl, msvc-link | visual-studio-tools | toolset_version | TOOL/HOST_ARCH/TARGET_ARCH/VERSION |
| windows-sdk | windows-kits | sdk_version | TOOL/TARGET_ARCH/VERSION |
| ffprobe, ffmpeg | registered-media-tools | package_version | TOOL/HOST_ARCH/HOST_ARCH/VERSION |

- `status`: `metadata_observed`, `not_inspected`, `absent_in_inspected_roots`, `unreadable`, `access_denied`, `ambiguous`, `invalid_metadata`, `resource_limit`, `provenance_unverified`, `hash_mismatch`, `changed_during_read`, `version_unverified`. Não existe `available`, `ready` ou “ausência global”. Apenas para `metadata_observed`, PE exige `file_sha256`, `size_bytes` (1–128MiB), `machine` igual à arquitetura host e `file_version` (quatro números 0–65535); SDK exige `set_sha256` do conjunto previamente declarado, sem afirmar completude real. Para os demais estados esses campos não são admitidos. Se a versão do candidato é desconhecida, não invente placeholder numérico: omita o candidato desconhecido e não alegue completude nem ausência global. O contrato exige uma versão identificada inclusive nos estados de ausência ou não inspecionado. Versão toolset/SDK/pacote não é a versão do recurso PE. O hash de um conjunto é só declaração, não validação dos arquivos.
- Saída aceita: `status:manifest_validated`, hashes de manifesto, catálogo embutido, contexto, decisão e requisitos, host/target, entradas com `evidence_class:assertion_only`, `provenance_status:unverified`, `signature_status:not_checked`, journal limitado de etapas e `replay_protection:binding_only_no_state`. A validação do manifesto não revalida bytes PE: a relação deve ser conferida pelo responsável independente. Ambos os comandos retornam `qualification:not_established`, `physical_host_adapter:not_verified`, `execution:not_performed`, `network_isolation:not_asserted`. Rejeições exit 2 com motivo fechado e journal de rejeição, sem dados brutos. Limite de leitura stdin de cinco segundos; não iniciar um stream interativo.
- Após validar, qualquer coleta física ou execução de compilador/SDK/decoder exige adaptador, contrato/ownership, prova de segurança, autorização e oráculo separados. Ausência de capacidade, licença ou evidência continua bloqueando o requisito. Não altere perfis de validação, decisões e aceites em função desse relatório.

## Pesquisa técnica suplementar, sem perder a pesquisa de negócio

Quando o conjunto de fontes sobre o negócio já estiver completo e faltar documentação de tecnologia ou interface, **não elimine fontes de domínio e não transforme um produto visual em “sem interface”**. A fábrica deve explicar a necessidade e preparar a pesquisa adicional para o usuário, sem exigir que ele escreva JSON ou escolha uma stack arbitrária. Não mude o contexto, o especialista, consultas funcionais ou recomendações de capacidades apenas para acrescentar documentação técnica.

O modo legado continua válido quando todas as fontes obrigatórias da seleção já estão na preparação de domínio. Quando houver fonte técnica adicional, a decisão proposta declara `research_mode: supplemental-v1`. O agente registra somente fontes técnicas necessárias à seleção, com um documento `technical-research` de schema_version 1, context_sha256, technology_sha256 (corpo da decisão sem approval, retornado por technology-check), sources, coverage e synthesis no formato de pesquisa de domínio. Não duplicar uma fonte já existente no domínio, nem incluir fontes extras da opção não escolhida. As fontes técnicas têm limite independente de 12; a pesquisa de domínio mantém seu limite e verificações. O modo explícito não altera as exigências de contexto, especialista ou aprovação.

Com a decisão ainda proposed, o agente prepara a coleta autorizada e a revalidação do conteúdo efetivamente consultado, cada qual em saída nova. Exemplo de operação do agente (não pedir que o usuário execute):

```
npm run toolkit -- technical-research-collect --context-file .scratch/contexto-inicial.json --decision-file .scratch/decisao-tecnologica.json --preparation-file .scratch/pesquisa.json --technical-research-file .scratch/tecnica-proposta.json --output .scratch/tecnica-coletada.json
npm run toolkit -- technical-research-revalidate --context-file .scratch/contexto-inicial.json --decision-file .scratch/decisao-tecnologica.json --preparation-file .scratch/pesquisa.json --technical-research-file .scratch/tecnica-coletada.json --output .scratch/tecnica-revalidada.json
npm run toolkit -- technical-research-check --context-file .scratch/contexto-inicial.json --decision-file .scratch/decisao-tecnologica.json --preparation-file .scratch/pesquisa.json --technical-research-file .scratch/tecnica-revalidada.json
```

Coleta e revalidação usam o mesmo transporte HTTPS protegido da pesquisa de domínio. Se URL final ou conteúdo mudar, preserve o registro anterior, reveja os achados e faça nova coleta autorizada. Não use recibos de fixtures, de outras decisões ou fabricados; nenhum campo declarativo comprova execução real por si só. O check é local/offline: verifica vínculos, recibos, mapa de origem e fingerprint do transporte guardado, não prova nova consulta à internet, autoria dos achados nem que um pacote local não foi criado fraudulentamente. Guarde logs da execução oficial e valide a evidência independente. Faltas/alterações bloqueiam. Não enviar contexto de negócio, identificáveis ou credenciais nas URLs. Sem chamadas de rede implícitas no check.

Só após revisar e obter aceite humano real, o documento de aprovação precisa mencionar os dois identificadores exatos retornados por technical-research-check em linhas separadas:

- `technology_sha256: HASH_DO_CORPO_DA_DECISAO`
- `technical_research_sha256: HASH_DA_PREPARACAO_REVALIDADA`

No objeto approval, manter source_reference para o documento local sanitizado, acrescentar technical_research_sha256 e source_reference_sha256 (hash dos bytes do aceite) e registrar approved. O agente apresenta a decisão e consequências em linguagem acessível, não inventa aceite. Alterações no corpo da decisão, recibos, mapa ou evidência exigem reconciliar e reavaliar; não reutilizar automaticamente aprovação velha. Use technology-check também com --preparation-file e --technical-research-file. Criação/adoção recebe o pacote revalidado pela opção --technical-research-file; mantém a verificação do domínio e revalida o suplemento. Em projeto já adotado com tecnologia contextual aprovada, use ui-prepare --technical-research-file PATH --dry-run, confira a prévia e aplique somente após autorização. Estado aponta para arquivo imutável por hash em references/technical-research; perfil, estado e histórico ficam vinculados com recuperação. O suplemento não libera plano, geração de UI, desenvolvimento nem publicação. Não volte automaticamente ao modo legado se faltar um pacote ativo.

A aplicação suplementar real em produto adotado usa `ui-prepare --technical-research-file PATH` como ação explícita: revalida online exclusivamente as fontes técnicas antes da gravação e verifica novamente todos os insumos observados (incluindo o especialista) antes de aplicar o journal; não repete automaticamente as fontes de domínio. A prévia com --dry-run e os comandos de status/check são somente leitura, sem coleta. O modo legado sem novo suplemento não inicia pesquisa técnica. Se a rede não estiver disponível, preserve a proposta e explique a limitação; não aplique uma cópia sem essa verificação.

A coleta/revalidação produtiva não aceita transporte injetado. Um marcador `synthetic-test-v1` é exclusivamente de fixtures e o caminho produtivo o rejeita. O resultado local `verified_record` verifica o registro e não autentica bytes locais de modo independente; registros manipuláveis pelo usuário não são atestados de rede. Conserve a evidência da execução oficial; a aplicação efetiva e criação/adoção repetem a verificação técnica protegida onde exigida. Não usar dados/receipts artificiais para declarar esse caminho funcionalmente aprovado.
