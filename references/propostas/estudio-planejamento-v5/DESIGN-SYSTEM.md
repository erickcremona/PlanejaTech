# Estúdio de planejamento — design system proposto
- Identidade: fundo lavanda `#efedfa`; menu azul-noite `#101b46`; texto ameixa `#301047`; ação índigo `#3427df`; âmbar `#edaa39`, sucesso semântico verde `#146b4a`. Superfícies `#fbfaff`, texto secundário `#645777` e bordas `#d9d3eb`.
- Tipografia: Segoe UI/sistema local, corpo 16 px e títulos responsivos de 28–44 px; espaçamento base 4/8/12/16/24/32/48, raios 9–16px, botões >=46 px, foco dourado de 3 px. Ícones Lucide com nomes textuais; arte de livros gerada com transparência.
- Componentes: navegação lateral adaptável, botão primário/secundário, resumo contextual da turma, etapas, cartões de retomada, filtros, formulários e validação, aviso contextual, confirmação de saída, sucesso com conteúdo e resumo, estados vazios.
- Motion: hover 150ms, mudança de tela 200ms (opacidade e 5px de deslocamento), sucesso 260ms, arte de entrada 450ms; sem loop, parallax ou bloqueio. Preferência do sistema e configuração própria eliminam movimentos não essenciais.
- Interações de exemplo: os termos e campos variam de acordo com Educação Infantil, Fundamental e Médio; nenhuma habilidade inventada; IA desativada; rascunhos/aceites apenas na memória da demonstração.
- Feedback QA: identificador JS global conflitou com Window.top e foi encapsulado; ilustração inicial de fundo creme substituída por arte transparente; rótulo de botão não coincidia com o nome acessível, corrigido; datas recebem ajuda sobre idioma; etapa concluída mostra check; edição de item salvo não oferece sobrescrita como rascunho. Nova validação passou.
- Limites: protótipo HTML autocontido, não implementação React do produto; não integra dados, API, pacote ou mecanismos de persistência. Não substituir padrão aprovado sem o novo aceite vinculado ao conteúdo/hashes. Testes de leitor de tela, hardware Windows, desempenho de produto, QA formal e revisões independentes estão fora desta demonstração.

## Revisão 2 — densidade slim
- Modo compacto padrão: menu lateral 224 px, botões de 38 px, campos de 40 px, cartões com margens menores; texto principal mantém tamanho legível. Em telas estreitas os controles principais têm altura de pelo menos 44 px. Preferência "Componentes confortáveis" retorna ao visual espaçoso.
- Listas suspensas estilizadas com seta, estados de foco e seleção, e diálogo de pesquisa/adicionar para cadastros de componentes curriculares, escola, turno, periodicidade e recursos. Cadastro separado mantém o histórico com itens inativos.
- Movimento: transições do menu, cartões, foco, marcação de presença e confirmação; durações curtas, sem loop. Preferência Reduzir animações e preferência do navegador continuam funcionando.
- Novos componentes: calendário semanal, cartões rápidos, lista de alunos numerada, indicadores semânticos de chamada, lançamento de avaliações, histórico descritivo, editor de atividades, prévia A4 de relatório e assistência opcional simulada.
- Sem dados persistentes ou modelos reais. A UI de IA ilustra controles; o campo de credencial permanece desabilitado de propósito. O catálogo BNCC permanece sem códigos inventados.

## Revisão 3 — alinhamento e painel docente
- Cabeçalhos de campos compartilham altura e alinhamento vertical. Ações de pesquisa compactas não deslocam o campo ao lado. Em telas estreitas, a composição se reorganiza em uma coluna.
- Cadastro independente de turma fica no menu Turmas, sem o passo-a-passo de planejamento que não se aplica ao fluxo; ação final "Salvar turma", retorno a Turmas.
- Início: indicadores clicáveis, filtro de turma, semana navegável, gráfico de planos salvos/rascunhos, frequência de chamadas fechadas, aulas do dia e futuras, atalhos, rascunho e pendências acionáveis. Dados derivados de registros fictícios em memória; datas fixas de demonstração explicitamente identificadas. Animações curtas respeitam modo de movimento reduzido.
- Regra visual para produto: testar controles da mesma linha em tamanhos de janela representativos, incluindo rótulo simples, rótulo com ação auxiliar, data e lista personalizada. Comparar posição superior dos controles (tolerância até 1 px no protótipo), ausência de sobreposição/overflow e ordem visual. Confirmar estados com teclado, leitor de tela e browser real.

## Revisão 4 — ficha individual
- Lista de alunos com busca nome/número e síntese factual de frequência registrada, avaliações/observações e ações. A ficha usa cinco abas, cabeçalho de identificação minimalista, filtro de período, cartões slim, gráficos de resultados com escala explícita, histórico de frequência, observações/ações e montagem de relatório.
- A ficha acadêmica não exibe média oficial, classificação automatizada ou diagnóstico. Campo de conceito selecionável, opções gerenciáveis; na Educação Infantil, registros qualitativos. O relatório permite copiar inteiro ou bloco, revisar texto e gerar arquivo local; exibe origem fictícia.
- Catálogos iniciais identificados como padrão inicial ou exemplo; novas opções personalizadas, renomeação sem alteração retroativa de registros, inativação e reativação. O produto real precisa distinguir os catálogos neutros pré-carregados da base fictícia desta demonstração.

## Revisão 5 — perfil docente
- Link "Meu perfil" no cabeçalho do dashboard e na área de Configurações. Saudação dinâmica com o nome de exibição e prévia do documento no próprio formulário.
- Campos slim alinhados, validação do nome, tratamento em lista suspensa e controle de inclusão de identificação funcional desativado por padrão. Relatórios apresentam a identificação no cabeçalho e na linha de assinatura; a ficha atualiza texto mediante ação explícita.
