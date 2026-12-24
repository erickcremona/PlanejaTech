# PlanejaTech — Estúdio / Acompanhamento v1 (somente desenvolvimento)
## Escopo
Cinco etapas do plano aprovado pelo usuário para execução isolada, sem ativar o SDD oficial:
1. Alunos: matrícula por turma, vigência, transferência e lista; ficha individual por aluno/recorte.
2. Diário: ocorrência, lista vigente, presença/falta/justificada/pendente, fechamento, reabertura, registro da aula.
3. Avaliações: notas (inclusive zero), conceitos e tarefas; na Educação Infantil, acompanhamento descritivo sem classificação. Observações, intervenções e histórico.
4. Relatórios: prévia por recorte, revisão explícita, modelos locais, CSV/DOCX, impressão e PDF pelo navegador.
5. Agenda e materiais: lembretes, tarefas, biblioteca reutilizável e painel com indicadores locais.

## Referência e evidências
Plano candidato SHA-256 fd400440caf7154379c7d7a17c104a511374dc3f15983b4d50cbdb47fe0c0ac7.
Referência visual v5 SHA-256 1661cab6ea6377e55287f7bcff1dfde5f8ace011f42e41295e8362df4995cbff.
Testes de regressão em Linux: 84 Node, 35 navegador (Chromium 158), incluindo comparação geométrica de cinco telas em quatro larguras e duas densidades, acessibilidade automatizada e preferência de redução do movimento. Ficha: cinco abas verificadas por axe. Capturas pareadas conferidas. Os dados da interface são reais do armazenamento fictício, não os exemplos fixos do protótipo. Estados vazios, seleção segura, confirmação de gravação, revisão do relatório e textos de orientação diferem quando necessários. Não é certificação pixel a pixel de todas as telas.
Relatórios: exportação CSV e DOCX reais, PDF A4 do Chromium (uma página no ensaio curto), abertura/conversão do DOCX no LibreOffice. Não comprovada impressão física, paginação de todos os formatos ou compatibilidade com todos os editores.
Launcher: 9 testes de lógica/ACL e separação de caminho (incluídos nos 84), executados em Linux; ensaio separado da cópia empacotada confirmou perfil, turma, aluno e retomada com assets finais. Não executou o launcher Windows nem verificou ACL efetiva no Windows cliente.
IntegraTech feedback-close retornou no_findings. Estado e contexto oficiais preservados.
## Limites
Sem IA externa, uso de dados reais, autorização de produção, push/merge, assinatura de distribuição, pareceres formais independentes ou checkpoint SDD. O pacote destina-se exclusivamente ao teste acompanhado de dados fictícios. O Windows 10/11 precisa de validação no computador do usuário. Não desative proteções do sistema. O Assistente de IA e a preparação para uso real são posteriores.
