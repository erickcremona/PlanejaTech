# PlanejaTech — contexto de trabalho

Este é um produto real em desenvolvimento. A implementação segue a decisão tecnológica aprovada e o plano do produto, usando as capacidades disponíveis.

## Contexto do produto

Ajudar professores a efetuar o planejamento de aulas e outros planejamentos pedagógicos, reduzindo o trabalho manual sem substituir a decisão pedagógica.

Público: Professor do Ensino Fundamental (anos iniciais e finais), usuário individual; Coordenação pedagógica, destinatária dos documentos de planejamento, sem conta obrigatória; Estudantes beneficiados indiretamente, sem cadastro individual inicial.

### Resultados esperados

- Reduzir elaboração repetitiva e reaproveitar informações do planejamento do período nas aulas
- Organizar habilidades, conteúdos, metodologia, recursos e avaliação em linguagem familiar ao professor
- Gerar documentos editáveis e para conferência conforme o padrão de sua escola
- Permitir trabalho offline, preservando dados e retomada
- Assistência de IA facultativa e configurável pelo professor, com decisão pedagógica humana

### Escopo registrado

- Primeira entrega: planejamento integrado, individual e local para professores do Ensino Fundamental brasileiro, extensível a outros segmentos
- Cadastro de turmas e disciplinas; calendário e período configurável (mensal, bimestral ou outro)
- Seleção de habilidades BNCC e adaptação a orientações curriculares e modelos documentais da escola
- Plano do período e plano de aula vinculado, com objetivos, conteúdos, metodologia, atividades, recursos, avaliação e tempo
- Registro do realizado, replanejamento, duplicação e adaptação sem perder plano anterior
- Exportação local em Word (DOCX) e PDF, conforme modelo configurável da escola
- IA opcional: sugestões e rascunhos revisáveis, provedor/modelo escolhidos pelo professor; recursos essenciais independentes de IA
- Backup e restauração local; distribuição inicial instalável em Windows 10/11

### Critérios de sucesso

- Em um cenário fictício, o professor cria turma, disciplina, período e plano de aula vinculado sem repetir dados já informados, adapta uma cópia, registra realização e replaneja
- O professor encontra habilidades com códigos e fonte curricular verificável; sugestões de IA não substituem a referência oficial
- O plano fictício pode ser exportado em DOCX e PDF, com conteúdo e modelo conferidos e sem alterar o original
- O produto instalado em Windows 10 e 11 x64 funciona sem internet e sem instalar separadamente banco, Codex ou ferramentas de desenvolvimento; dados reaparecem corretamente após fechar e reabrir e em restauração de backup
- IA desativada não realiza chamadas; seu uso opcional exige configuração e autorização, revisão do resultado e controles verificáveis de gasto
- Comparação acompanhada com professor e planejamento equivalente mede tempo, retrabalho e clareza sem impor redução fictícia de tempo; metas quantitativas serão acordadas após observar a linha de base

Os fatos e as dúvidas atuais estão em references/business-context.json; consulte esse registro antes de continuar. Este resumo descreve o ponto de partida e deve acompanhar a evolução do produto.

## Estado e próximo passo

A identidade, as decisões técnicas e a fábrica de PlanejaTech estão registradas. Na materialização, a fase registrada é discovery e os gates de escopo/plano permanecem pendentes.

**Próximo passo:** leia references/project-state.json para confirmar o estado atual, revise o escopo e as dúvidas já registrados, consulte o especialista de domínio e prepare a próxima fase com critérios de aceite. Implemente somente após os aceites aplicáveis. Não reinicie cadastro, renomeação ou perguntas já respondidas.

Decisões: references/technology-decision.json. Especialista: references/domain-specialist.json. Governança: tools/PlanejaTech.IA.Toolkit/fabrica/governance.md. Não inferir requisitos, aprovação ou funcionalidades implementadas a partir da base técnica.
