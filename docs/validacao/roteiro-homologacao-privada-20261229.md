# Roteiro de homologação privada — PlanejaTech

Este roteiro se aplica a uma versão de teste identificada por hash e construída da mesma origem para Web, Windows e Android. A homologação ocorre em dispositivos particulares com conteúdo fictício. Ela não autoriza publicação, loja ou produção.

## Pré-condições do pacote

- Anotar versão, commit de origem, SHA-256 de cada artefato e data do build.
- Confirmar que os três artefatos se referem à mesma origem e que os receipts de build, segurança, QA e assinatura correspondem a esses hashes.
- Windows: confirmar instalador de homologação sem assinatura de produção e origem verificável.
- Android: verificar assinatura, identidade de pacote e versão. Atualização só pode preservar dados se a identidade de assinatura corresponder ao APK instalado anteriormente.
- Web: receber pacote estático íntegro, sem chaves/segredos e com lista de arquivos e hashes.
- Usar somente perfil de docente fictício e registros sintéticos. Não inserir nomes de estudantes reais, tokens ou credenciais.
- Se uma pré-condição falhar, parar e registrar artefato, etapa e mensagem sanitizada. Não mudar permissões nem controles do dispositivo.

## Execução por plataforma

| Plataforma | Passos | Resultado esperado |
|---|---|---|
| Web | Abrir localmente; conferir carregamento e navegação; criar perfil fictício; testar termos e painel de direitos; criar e reabrir um projeto de Estúdio; exportar e abrir o arquivo em leitor externo; testar modo offline. | Interface utilizável, direitos acessíveis mesmo quando o aceite está pendente, reabertura preserva o trabalho, exportação abre e nenhuma função exige envio de dados pessoais. |
| Windows | Instalar como usuário padrão; iniciar e encerrar; repetir a jornada Web; reiniciar o aplicativo e o computador; instalar a atualização sobre a versão anterior sem desinstalar; verificar perfil, histórico e assinatura; desinstalar ao final conforme instruções do pacote. | Instalação sem elevação indevida, runtime local funcional, dados fictícios preservados na atualização e identidade consistente. Registrar alertas do sistema sem os contornar. |
| Android | Instalar APK; conferir nome/versão; completar termos e painel de direitos; salvar e reabrir conteúdo fictício; testar exportação pelo seletor nativo; atualizar sobre o APK anterior sem desinstalar; conferir dados e signer; testar offline. | Fluxo nativo funcional, exportação concluída apenas após confirmação observada do destino, atualização aceita com a assinatura esperada e dados fictícios preservados. |

## Estúdio, LGPD e acessibilidade

- Criar e editar roteiro, apresentação, narração/áudio autorizado e vídeo com mídia sintética; cancelar uma exportação e confirmar que não aparece como concluída.
- Conferir PPTX em leitor externo, incluindo áudio global e por slide, sincronização, duração, integridade e reabertura nas três interfaces.
- Testar aceitação por versão/hash, cancelamento, recuperação, revogação e acesso aos direitos. Não marcar aceite legal ou conformidade regulatória.
- Percorrer teclado, leitor de tela, foco, contraste, escala de texto e alvos de toque nos ambientes disponíveis. Registrar versão do leitor/OS e cada resultado.
- Não usar geração paga, serviço externo ou dados reais.

## Registro de cada caso

Para cada passo, anotar `PASS`, `FAIL` ou `NOT VERIFIED`, versão/plataforma, hash do artefato, pré-condições, resultado observado e evidência sanitizada. Não capturar conteúdo pessoal, credenciais, tokens ou dados completos do perfil. Manter falhas, cancelamentos e casos não executados no relatório.

## Limite de conclusão

A homologação particular documenta o comportamento observado naquela máquina. Ela não substitui CI, revisão independente, provas nativas pendentes, gates SDD, aceite do controlador, qualificação do dispatcher ou decisão separada de release público.
