# Próximos incrementos — candidato, não implementado

## Achados reais
- O catálogo atual lista modelos e protege credenciais, mas retorna generationAvailable:false; não equivale a autorização de gerar imagem. O transporte API existente de texto opera apenas em fixture na homologação.
- O plano ChatGPT atual tem fluxo contextual de texto e confirmação separada; fonte oficial de imagens informa cobrança distinta da assinatura (https://developers.openai.com/api/docs/pricing). Não presumir que GPT Luna/Plus tenha acesso a Image API.
- A primeira fase já reutiliza modelos offline, galeria, ilustrações originais, rotina, história e cartas; não afirma gerar arte nova por requisição externa.
- A ficha individual já reúne observações, intervenções e frequência; relatório descritivo usa fatos locais. Não duplicar matrícula, aluno ou observação; agregar portfólio por referência com data/categoria/atividade e contatos preparados como rascunhos.
- O app é local/offline nos três frontends. Importar ou fotografar produções reais exigirá prova adicional de privacidade, autorização/armazenamento, exclusão/backup; não usar fotos reais em QA ou enviar ao provedor.

## Etapa de criação com IA
1. Particionar capacidades de texto/imagem e modo manual. Manter o combo existente e preferências na conta; não oferecer fallback pago ou selecionar modelo de imagem pela heurística do nome. Imagens originais locais são modelos, não chamadas de IA do professor.
2. Adicionar importação local explícita de PNG/JPEG com limites, validação binária e armazenamento privado/controle de acesso; conteúdo não executável. Provar arquivo invalidado, tamanho, versão, persistência, impressão, cópia e isolamento em Android/Windows/web. Abertura/seleção nativa segue bridge SAF existente; revisar segurança.
3. Analisar provedor somente sob capacidade comprovada: fonte oficial Image API (https://developers.openai.com/api/docs/guides/image-generation). Uma única operação de tamanho/qualidade explícitos, prompt sem identificadores, nenhuma foto real de criança; exibir destino, prompt, preço estimado, limite e consentimento específico. Reserva transacional antes de despachar, bloqueio se preço/capacidade/custo não confirmado, sem fallback, pausa em resultado incerto, sem retry automático. Credenciais apenas do cofre validado; nunca no renderer, saídas brutas ou log. Fixture determinística para E2E e nenhuma chamada real no CI. Ativação real somente após revisão independente, elegibilidade, preços vigentes e teste autorizado.
4. Incluir texto criativo revisável por fluxo contextual seguro; tema livre só se passar pela fronteira de confiança já aprovada, sem concatenar nomes ou dados de alunos. Não fazer análise de crianças via IA.

## Etapa de rotina e documentação
- Rotina visual editável por ordenação e habilitação de cartões, duração flexível, prévia e impressão; sem pretender diagnóstico. Testes por faixa infantil e redução de movimento.
- Portfólio individual: registros de vivências, produções descritas e falas autorizadas, relacionamentos imutáveis com matrícula/escopo, intervalo validado e data, incluir no relatório apenas registros observados, confirmar revisão. Bibliotecas originais continuam offline. Comunicação: rascunho revisável com cópia/impressão só; nenhum envio automático.
- Materiais Fundamental/Médio: reutilizar conjunto atual, adicionar editor de questões e respostas com gabarito separado, revisão de consistência, apresentações e rubricas. Infantil sem notas, testes formais ou hierarquia de objetivos.
- Sequência de testes: prova local, E2E real web, desktop e Android, migração e retomada, acessibilidade/visual fiel. PRs pequenos e build conjunto após CI. Formal/prod permanece distinto.

Candidato local: rotina visual reordenável, categorias de portfólio, registros locais e relatórios/comunicados de apoio (v17); aguardam CI após PR #10. Nenhuma chamada externa nem foto real.
