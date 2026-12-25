# Ateliê multimídia e reflow — plano de implementação
**Spec:** proposta.md e atelie-mobile.jpg aprovados.
**Objetivo:** estratégias de criação infantil reutilizáveis e editor animado local, não dependente de serviços externos; IA opcional apenas sugere.
**Arquitetura:** React compartilhado + domínio Node/SQLite e sessão/CSRF existentes; adaptadores de gravação de arquivos por superfície, sem serviço pago/novo runtime obrigatório.
## Etapas independentes
1. Responsividade compartilhada. Exercitar páginas reais em 320/360/390/412/780/1024/1280, teclado, menu compacto, estados de dados longos, reflow sem corte, toque ≥44px, animação reduzida. Alterar apenas style.css/main.jsx se necessário e testes de reflow. Regressões antigas devem passar.
2. Projeto animado: testes primeiro, API /api/animation com list/get/save/duplicate (UUID/operação/revisão), modelo com título, faixa etária e cenas estritamente validadas: até 12 cenas, 1–15s cada (60s total), texto curto, cenário/personagem/movimento de lista local, sem links; revisão invalida ao editar. Migração aditiva; manter dados antigos.
3. Editor compartilhado: galeria, começar em branco, sugestão opcional, lista de cenas reordenável, edição/duplicação, prévia, salvar/reabrir/revisar. Gerar vídeo real local da prévia com limite, cancelamento, selecionar tipo detectado, salvar pelo adaptador e confirmar reprodução. Testar com dados fictícios e sem IA real.
4. Criação livre: sugestões de atividades e histórias alternativas em rascunho, teatrinho e cartões/vivências, IA contextual opcional. Não enviar registros pessoais. Aceite professor (aplicar/recusar/editar/pedir nova proposta). Salvo e recuperável; não alterar materiais existentes.
5. QA E2E web real, desktop instalado, Android emulador e prova exportação quando suportada. Integrar após verde, comprovar release de homologação alinhado à main e entregar três links. Registro de lacunas e achados IntegraTech.
## Casos críticos
- entrada muito longa/inválida, duração total excedida, versão conflitante; nenhum dado corrompido.
- interromper animação/exportação e retornar, arquivo parcial não apresentado como pronto.
- respostas IA malformadas, recusa/alternativa e desligada: preservar cenas, não gastar automaticamente.
- dispositivo reduzido, fonte ampliada, scroll/reflow, integração com menu; não capturar clique por sobreposição.
- conteúdo original e biblioteca preservados, reinício e mesmos dados nas interfaces compatíveis.
