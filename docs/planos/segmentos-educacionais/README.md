# Evolução: PlanejaTech para Educação Infantil, Fundamental e Médio

Situação: proposta de evolução em descoberta (23/12/2026), não aceite de desenho/SDD, não implementação. O responsável confirmou que abriu o pacote de homologação e pediu as duas novas etapas, pesquisa externa e nova homologação pelo fluxo correto do toolkit. Preservar o plano ativo, consultas anteriores, checkpoint e evidências; não transformar aceites anteriores em aceite de novos hashes.

## Pesquisa exploratória e efeito na funcionalidade

- [BNCC (MEC)](https://basenacionalcomum.mec.gov.br/images/BNCC_EI_EF_110518_versaofinal_site.pdf), seção Educação Infantil: seis direitos (conviver, brincar, participar, explorar, expressar-se, conhecer-se), cinco campos de experiências e três grupos etários aproximados (bebês: zero a 1 ano e 6 meses; crianças bem pequenas: 1 ano e 7 meses a 3 anos e 11 meses; crianças pequenas: 4 anos a 5 anos e 11 meses). As faixas não são limites rígidos de desenvolvimento. O [portal oficial de download](https://downloadbncc.mec.gov.br/) distingue filtros das três etapas; não se importou nem verificou o catálogo integral.
- [DCNEI, Resolução CNE/CEB nº 5/2009, arts. 9–10](https://portal.mec.gov.br/docman/dezembro-2009-pdf/2296-cne-resolucao005-2009-pdf) e [orientação pedagógica de Araucária](https://wiki.araucaria.pr.gov.br/books/educacao-infantil/page/planejamentos): planejar vivências com intenção pedagógica, acolhida, rotina, brincadeiras, interações, espaços, materiais e mediação. Observação/registro do desenvolvimento sem ranking, notas para promoção ou classificação. a escola pode adaptar o modelo.
- [LDB consolidada](https://legis.senado.gov.br/norma/551270/publicacao/34619663), [Lei 14.945/2024](https://planalto.gov.br/ccivil_03/_ato2023-2026/2024/lei/l14945.htm), [DCNEM: CNE/CEB nº 2/2024](https://portal.mec.gov.br/conselho-nacional-de-educacao/atos-normativos--sumulas-pareceres-e-resolucoes/30000-uncategorised/91211-resolucoes-ceb-2024) e [MEC: IFA](https://www.gov.br/mec/pt-br/politica-nacional-ensino-medio/ifa_apresentacao.pdf): formação geral básica e itinerários articulados, áreas do conhecimento e ofertas que variam por rede. Não assumir distribuição de habilidades por série, matriz de itinerário ou currículo local universal.

A pesquisa exploratória via buscador não é recibo de pesquisa do toolkit. Contexto candidato e preparação estão em references/propostas/segmentos-educacionais. Regenerar especialista e consulta sobre o novo contexto por mecanismo oficial e vincular as decisões/planos antes de implementar. A coleta CI utiliza apenas URLs públicas e não dados pessoais.

## Direção recomendada de interface e domínio

Preservar identidade visual e percurso atual: escolher turma → planejar período → planejar aula/experiência → salvar/retomar. O professor escolhe a etapa primeiro; campos e rótulos adaptam automaticamente. Trocar a etapa limpa apenas campos incompatíveis do formulário ainda não gravado, com proteção existente contra perda. Turmas e planos salvos nunca mudam de etapa implicitamente.

| Etapa | Cadastro | Planejamento |
| --- | --- | --- |
| Infantil | grupo etário creche/pré-escola, turma, campo de experiências principal ou integração de campos | período semanal/mensal etc.; objetivos de aprendizagem e desenvolvimento; propostas de vivências; acolhida/rotina; mediação; espaços e materiais; observação e registro. Tempo flexível, sem exigir minutos. |
| Fundamental | ano 1–9 e disciplina como hoje | período e aula com objetivos, conteúdo, metodologia, atividades, recursos e avaliação. |
| Médio | série 1–3, formação geral básica com componente e área correspondente, ou itinerário de aprofundamento da área, conforme oferta da escola | objetivos, conteúdos, metodologia, atividades/projetos, recursos, avaliação e replanejamento; currículo local orienta a distribuição por série. |

No Infantil: campos oficiais por referência (O eu, o outro e o nós; Corpo, gestos e movimentos; Traços, sons, cores e formas; Escuta, fala, pensamento e imaginação; Espaços, tempos, quantidades, relações e transformações), com opção de vivências integradas. Não representar pré-escola como disciplina nem usar campo "nota"; observações ficcionais/não identificáveis. No Médio: componentes das quatro áreas, inclusive Física, Química, Biologia, Filosofia, Sociologia e Inglês; opções por área de aprofundamento. Itinerários técnicos e EJA ficam fora deste incremento. Nenhum código de habilidade inventado. Catálogo oficial completo, currículo municipal/estadual e exportação são evoluções separadas, não requisitos falsamente cumpridos.

## Critérios para o plano e verificação

- Validação de domínio deve rejeitar combinações etapa/série/faixa incompatíveis e não só esconder opções na UI. Reusar representação relacional atual onde suficiente, evitando alteração de banco desnecessária. Se a especificação exigir novos campos persistidos, migração versionada transacional, prova de atualização e estratégia de rollback são obrigatórias. Não alterar a semântica dos registros já gravados no Fundamental.
- Reaproveitar objetivos e conteúdo entre período e aula/vivência, salvar rascunho e retomar corretamente. A avaliação do Infantil será observacional; sem dados de alunos.
- Três jornadas reais no navegador com dados fictícios: criar turma, período, salvar/reabrir aula ou vivência, reabrir aplicação e confirmar segregação das três etapas, sem chamadas externas. Testar mudança de etapa, invalidez de combinações, acessibilidade/teclado, foco, janela pequena, contraste, erros e preservação de dados do pacote anterior.
- Rodar regressões existentes, QA isolado, UX, código, dados, arquitetura e segurança aplicáveis ao candidato. Gates não substituídos por CI comum. Classificação preliminar N3 (regras e módulos de domínio, persistência, UX direto) sem mudança de plataforma. Confirmar classificação no desenho.
- Gerar novo pacote portátil Windows x64 com runtime oficial verificado e oráculo real de extração/jornada. Teste de cliente Windows do responsável comprovará abertura daquela versão; não inferir Windows 11 nem produção pelo teste anterior. Não publicar Store, comprar certificado, habilitar IA, inserir dados reais, ou alterar segurança do Windows.

A arquitetura continua local, UI web offline e banco SQLite. Não criar novo servidor, stack ou dependência só para estender a etapa. Reutilizar a mesma interface e documentação contextual. Formalizar plano, revisão e aceite com artefatos e hashes regenerados; manter piloto atual operacional enquanto a extensão é validada.
