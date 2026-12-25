# Estúdio Criativo — desenho candidato aprovado visualmente

Em 24/12/2026 Erick aprovou as três telas deste diretório, autorizou implementação por etapas e pediu seguir o fluxo até o repositório. Preservar o sistema visual atual (azul escuro, índigo, ameixa, lavanda, tipografia e componentes compactos). As imagens de referência não são o aplicativo executável. Web, desktop e Android usam frontend/dominio compartilhados, sem substituir funcionalidades anteriores.

## Domínio consultado (CTO, orientação consultiva)
Skill do especialista de domínio registrada em references/domain-specialist.json, lida nesta sessão; não é novo parecer independente. Precheck design ready e capability-status current; consulta documental pública de 24/12, não recibo de collector:
- BNCC: https://basenacionalcomum.mec.gov.br/images/BNCC_20dez_site.pdf — direitos, campos e objetivos por faixa etária, brincadeiras/interações. Não gerar códigos curriculares por hipótese; fonte curricular real continua bloqueada.
- MEC: https://www.gov.br/mec/pt-br/media/seb/pdf/publicacoes/educacao_infantil/indic_qualit_educ_infantil.pdf — rotinas, observação, comunicação com família.
- NAEYC: https://www.naeyc.org/resources/pubs/tyc/winter2023/what-will-we-make — experiências artísticas abertas; foco no processo, não em todas as crianças produzirem cópia.
- https://www.ucdenver.edu/center-for-innovative-design-and-engineering/community-engagement/adapt-to-impact/gross-motor-grp/school/using-visual-schedules-in-early-childhood-classrooms — rotinas visuais e transições inclusivas.
- https://www.canva.com/ai-for-teachers/ — referência funcional de materiais e modelos, não integração nem licença de ativos.
- UNESCO https://www.unesco.org/en/articles/guidance-generative-ai-education-and-research?hub=387 e ANPD https://www.gov.br/anpd/pt-br/assuntos/noticias/anpd-divulga-enunciado-sobre-o-tratamento-de-dados-pessoais-de-criancas-e-adolescentes — proteção de crianças e controle humano.

## Etapas e limites
1. Galeria, kits com modelos originais offline por faixa etária, tema, duração, materiais escolhidos, turma/componente opcional, biblioteca local, duplicação, edição, revisão e impressão A4/econômica. Sem dados reais no QA. Não formar julgamento ou classificação de crianças; atividade de arte aberta e segurança de materiais/supervisão por idade.
2. Assistência contextual de texto mediante os fluxos existentes de autorização/revisão/custo; arte por provedor somente após validação de capacidade e controles específicos (API de imagem não é franquia ChatGPT, não fazer fallback pago). Permitir criações manuais sem IA e sem internet. Nenhum nome/arquivo de aluno nas chamadas. Não representar ilustração local como arte gerada pelo usuário.
3. Rotina visual, sequência de vivências, portfólio e relatórios descritivos fundamentados em registros locais; comunicação com famílias como rascunho sem envio; não acrescentar informações que não foram observadas.
4. Expansão de materiais para Fundamental/Médio; avaliações/gabaritos revisáveis, apresentações e rubricas.
5. Revisão, testes E2E de cada superfície, CI, integração após verde, publicação de homologação humana separada, não produção.

Arquitetura: evolução aditiva dentro das fronteiras já aprovadas (React/Node SQLite/servidor local e sessão existente, Android WebView/Electron), sem nova dependência runtime ou serviço neste primeiro incremento. Uma biblioteca própria com registros revisáveis, vínculo opcional à turma, nenhuma alteração dos registros anteriores. Migração privada e transacional preserva backup. Saídas de professor revisadas explicitamente.
Revisões formais independentes anteriormente adiadas permanecem pendentes, não substituir por CI; avaliar cada nova etapa pelo toolkit antes de liberar. Novo escopo externo, credenciais, serviços pagos e dados reais fora da primeira etapa. O SDD ativo anterior não será substituído.

O mockup aprovado do editor original tem SHA-256 3cf99e5c63c12c30f5f58a728fb5abc24be031d91821715006cd023d7d29b381 (conservado na entrega visual da conversa). A cópia no repositório e as ilustrações foram otimizadas proporcionalmente para caber no limite da varredura de arquivos, sem alterar composição, sem exceção de segurança.
