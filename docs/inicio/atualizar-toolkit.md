# Atualizar o toolkit sem perder seu projeto

Uma atualização do PlanejaTech não deve ser confundida com a atualização do seu aplicativo. Ela só altera o motor de orientação/desenvolvimento e precisa preservar as informações do seu produto.

## Peça ao agente

> Confira qual versão do PlanejaTech está instalada no meu projeto e quais melhorias preciso. Prepare uma comparação antes de atualizar. Preserve minhas personalizações, os planos e aprovações, as tarefas em andamento, os históricos e as evidências. Explique como voltar ao estado anterior se algo não funcionar.

## O agente deve conferir antes de qualquer alteração

- Qual é o projeto e a fonte de origem corretos; versão local e versão pretendida, registradas por commit ou tag e checksum; se já existe uma tarefa ativa ou arquivos modificados.
- Quais arquivos são do núcleo e quais foram personalizados. Não use adoção/criação de projeto para atualizar uma cópia existente; não sobreponha o repositório original por uma cópia do modelo.
- A compatibilidade de runtime, comandos, contratos e migrations para a versão alvo. Leia os avisos e registre se será preciso abrir um novo ciclo aprovado.
- Um plano de backup, comparação e recuperação que preserve contexto, decisões, plano ativo, aceites, identificadores/hashes de execução, orçamento conhecido/indeterminado, checkpoints, arquivos de produto e remotos. Guarde os registros localmente, sem expor dados privados.

Faça primeiro a simulação isolada em cópia independente. Se a alteração for viável, apresente o diff de áreas, os testes e as incompatibilidades em linguagem simples e peça a autorização correspondente antes de aplicar mudanças ao projeto real. Atualização do núcleo não aprova nova arquitetura, não reativa tarefas concluídas e não libera operações pagas. Se houver conflito, pare aquele passo, preserve o estado e ofereça uma reconciliação segura. Não copie o baseline do modelo por cima de um projeto adotado, nem invente uma prova para fazê-lo passar.

## Depois de atualizar

Valide toolkit, adaptação do provedor e roteiro de uma pequena tarefa fictícia no ambiente autorizado. Confira novamente os checkpoints, versões e próximos passos do projeto real. Se precisar de rollback, use a cópia preservada e registre o que ocorreu. O toolkit ainda não fornece um atualizador automático universal: essas verificações são uma orientação humana/assistida, não um mecanismo de migração já certificado.
