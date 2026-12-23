# Isolamento de execução no Windows

Use este fluxo quando um produto precisar processar arquivos, documentos, conteúdo remoto ou outros dados não confiáveis em subprocessos. É uma referência operacional para adoção e implementação; não significa que todo produto precise de sandbox nem que o toolkit já forneça um executor AppContainer pronto para qualquer stack.

## Escolha e aceite do perfil

Registre no desenho de segurança e no plano SDD quais dados não confiáveis serão processados, quais recursos o worker precisa e quais fronteiras devem ser impostas. Para um worker Windows cujo requisito aprovado seja isolamento por AppContainer clássico, registre o backend `windows-appcontainer-classic-v1`. A seleção depende do contexto e do aceite de segurança do produto.

O worker deve receber somente os arquivos e recursos explicitamente autorizados. A política deve negar acesso fora do diretório de trabalho, limitar CPU, memória, disco, tempo e saída, e negar rede por padrão quando a tarefa não exigir rede. Se houver acesso de rede, documente destinos e portas permitidos e valide a negação de tráfego não permitido. Não use execução no host como fallback silencioso quando o AppContainer não estiver disponível.

## Provas obrigatórias

Antes de executar código candidato, valide no host Windows real a disponibilidade das APIs e do backend, o contexto do processo chamador, a criação do worker restrito e cada controle de fronteira definido para o perfil. As probes devem estar vinculadas ao hash do candidato, ao conjunto exato de arquivos e à configuração testada. Registre recibos verificáveis, sem conteúdo do documento, segredos ou saída bruta.

Um resultado só pode ser `passed` quando todas as probes obrigatórias e os oráculos originais passarem. Runtime ausente, probe inconclusiva, rede não comprovada, limite excedido, arquivo fora da allowlist ou host incompatível mantém a validação bloqueada. Teste simulado, inspeção estática ou execução normal de subprocesso não substituem a prova de isolamento. Não reaproveite recibos após mudanças no candidato, nos oráculos ou na política.

## Revisão e integração ao projeto

O plano aprovado define os pareceres obrigatórios. Preserve integralmente os pareceres e as provas de segurança exigidos para o fluxo; para novas adoções, determine esse conjunto pelo risco e registre-o no plano, sem copiar automaticamente papéis ou contagens de outro produto. A revisão independente de segurança deve avaliar se as provas de rede e de isolamento são suficientes. Se não puder confirmar a evidência, mantenha o gate bloqueado.

Durante a adoção, inclua esta referência no pacote e no contexto do novo projeto. Se o produto não processar dados não confiáveis em subprocessos, registre a não aplicabilidade com justificativa. Se precisar do perfil, planeje sua implementação para a stack aprovada, as probes reais em Windows e os testes negativos antes de iniciar o código; não afirme que o perfil está disponível somente porque a documentação foi copiada.

Na implementação, preserve os oráculos congelados, acrescente testes para cada fronteira e para os caminhos de falha, execute em CI Windows compatível e vincule resultados ao candidato. Faça a revisão independente requerida e reaudite após as correções. Qualquer mudança no backend, permissões, rede, limites ou mecanismo de isolamento exige nova prova e novo parecer de segurança.
