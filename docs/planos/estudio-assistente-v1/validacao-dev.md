# PlanejaTech — Estúdio / Assistente v1
Candidato de desenvolvimento isolado, somente dados fictícios. Inclui perfil, cadastros, planejamento, alunos, diário, notas, ficha, relatórios, agenda e materiais do Acompanhamento v1 e a assistência simulada.

## Assistente
- Configuração persistente, desligada por padrão, seleção de provedor/modelo ilustrativos, campo de credencial bloqueado, teste de conexão explicitamente simulado.
- Limite e consumo cumulativos em centavos fictícios, operação idempotente, revisão concorrente, sem reset ao trocar provedor e sem fallback pago. Opção de modelo local fictício com custo ilustrativo zero.
- Sete tipos de exemplos predefinidos por segmento (estrutura, atividades, avaliação, critérios, prova/atividade, materiais e adaptação). Educação Infantil: registros descritivos sem notas/classificação. Nenhuma habilidade BNCC oficial presumida.
- Prévia editável e descarte; dentro de uma aula, acrescenta ao campo apropriado após ação explícita, preserva texto anterior e exige salvar pelo fluxo normal. Entrada de geração aceita apenas tipo/segmento e IDs técnicos de operação, não texto livre, credencial, URL ou identificador de aluno. Sem chamadas externas.
- Migração aditiva v10; pasta de ensaio separada.

## Evidência observada
- Fonte Acompanhamento anterior conferida pelo SHA-256 50a203f6985b9f5bd323c7bca1e2b76d7838ca4fe87f1b4b3c5c97cef9919b23, pacote anterior f514be7aeb28f9ea79dd2e243fc12de64f54679e608732cccf6880c137d9071d. Preservados.
- 91 testes Node aprovados, incluindo os 7 novos de API, segurança de fronteira, orçamento/replay/concorrência, persistência e migração.
- 39 testes Chromium aprovados, incluindo 4 novos cenários de interface/visual. 16 comparações de medidas (duas telas × quatro larguras × duas densidades), sem overflow ou violação axe detectada nos recortes; capturas pareadas visualmente inspecionadas. Padrão Estúdio mantido; rótulos claros de simulação e estado persistido distinguem a implementação do protótipo. Não é aprovação pixel a pixel ou certificação integral de acessibilidade.
- Build Vite aprovado. Smoke independente da cópia empacotada em Linux/Chromium: perfil, configuração, geração, bloqueio de orçamento e retomada após reinício.
- Plano candidato SHA f64a4e3aeed04bef9f04bd5a629f225a20d13064a7f11a5223fb1d6ad087cea0. Contratos do contexto/especificação/desenho/plano e consulta de domínio passaram; a consulta foi registrada em uma cópia separada. Toolkit original recuperado de um commit público somente para verificação documental; estado anterior local não foi recriado nem ativado. A checagem SDD formal bloqueou pela recomendação de capacidades stale nesta cópia; não constitui aceite formal. feedback-close: no_findings.
- Nenhuma mudança na main ou publicação. Sem pareceres independentes formais, sem integração real nem autorização para usar dados reais. Windows 10/11 cliente e proteção efetiva de armazenamento devem ser verificados antes de uso real. Sem assinatura de distribuição.
