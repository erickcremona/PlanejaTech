# MSIX: prova técnica de distribuição confiável (não publicar)

23/12/2026. O ensaio EXE de Inno Setup passou no Windows Server (run 51359827303), mas a instalação em computador cliente mostrou um aviso SmartScreen de aplicativo sem reputação; a execução no cliente não foi comprovada. Preservar PR #3, artefato, evidências e estado SDD. A escolha de explorar MSIX pela Microsoft Store evita comprar um certificado separado; conta de desenvolvedor criada conforme relato do responsável. A identidade oficial ainda deve ser conferida no Partner Center. Não submeter à loja nesta prova, nem instalar certificado em computador de usuário.

## Alternativas e limites
- EXE assinado externamente: preserva distribuição direta, mas exige identidade/certificado confiável e não garante reputação imediata.
- MSIX pela Store: assinatura pela plataforma e possível audiência privada após certificação. Recomendado para investigar. A versão de CI usa identidade fictícia e certificado temporário restrito ao runner descartável; pacote não serve ao usuário final.
- PWA hospedada mudaria operação local/offline; não é necessário alterar a arquitetura neste momento.

## Etapas da prova
1. Gerar manifesto de identidade fictícia, x64, Windows 10 2004/11, versão de quatro partes, ativos visuais derivados do logo do produto, sem segredos nem conta Store. Na futura versão de loja usar os campos exatos do Partner Center; nome disponibilizado não equivale a identidade conferida.
2. Compilar iniciador Win32 pequeno com runtime estático; iniciar o Node embarcado com caminhos absolutos sem shell e preservar o código de retorno. Testar caminho com espaços, ambiente de opções Node contaminado e falha do child. Reusar UI, banco e servidor local existentes; nenhuma alteração do código de produto.
3. Gerar pacote com SDK em Windows runner, assinar com certificado de ensaio efêmero e testar instalação e runtime empacotado, sem Node externo. Não distribuir certificado nem pacote de ensaio ao cliente. Capturar logs e hashes, distinguir build, instalação, ativação e testes.
4. Investigar a virtualização de AppData: não presumir preservação na desinstalação. AppData virtualizado pode ser removido na desinstalação do MSIX. Antes de usar dados reais, backup/restauração do usuário, migração, atualização e rollback são obrigatórios e precisam de revisão. A prova usa somente fixture e perfil descartável.
5. Após a prova: criar nova versão candidata com identidade oficial, avaliar política de execução full-trust e abertura do navegador, segurança, dados e UX; preparar política de privacidade e listagem. Somente com aprovação e gates aplicáveis, submeter para audiência privada; testar o pacote de loja no Windows 10/11 com conta comum. Não declarar compatibilidade, certificação nem publicação antes das evidências.

Fontes oficiais consultadas em 23/12/2026:
- https://learn.microsoft.com/pt-br/windows/apps/package-and-deploy/code-signing-options
- https://learn.microsoft.com/en-us/windows/apps/publish/store-readiness-checklist
- https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/visibility-options
- https://learn.microsoft.com/windows/msix/package/create-app-package-with-makeappx-tool
- https://learn.microsoft.com/en-us/windows/msix/desktop/desktop-to-uwp-manual-conversion
- https://learn.microsoft.com/en-us/windows/msix/desktop/desktop-to-uwp-behind-the-scenes

## Primeiro ensaio e correção do executor (51376929605)
Windows Server compilou, empacotou, assinou, verificou assinatura e registrou instalação com identidade fictícia. A chamada direta do Node sob WindowsApps, fora da ativação de pacote, foi negada (Access is denied). Nenhuma etapa da interface ocorreu. Não alterar ACLs, propriedade ou privilégios. Usar a API oficial de ativação por AUMID (IApplicationActivationManager), conferir processo filho e endpoint loopback com API não autenticada recusada. Prova E2E separada com segunda entrada exclusiva do pacote CI, usando o mesmo runtime, código e assets instalados, DB fictício e navegador controlado. A URL de inicialização de uso único fica apenas no diretório temporário específico do runner e não integra artefatos. O gerador impede a entrada QA em identidade de produção; uma futura versão Store deve excluir executável/script QA. Não equiparar a entrada QA à abertura visual do Menu Iniciar ou validar preservação do AppData por ela.

Fonte: https://learn.microsoft.com/windows/win32/api/shobjidl_core/nf-shobjidl_core-iapplicationactivationmanager-activateapplication .
