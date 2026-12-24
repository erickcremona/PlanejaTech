# Patch V3.1 — inicialização do DPAPI no Windows 10
Data 2026-12-24 UTC. Base fonte V3: 4a8fce076fb8acdab2741b65a9288433d606d39c85ba7f315524c03a32ed5806. Pacote V3: afeb0dda99a668184376927da4c1c127870ac24448c2566c4e50937fbf2ef998.
## Evidência observada pelo usuário
Windows 10 build 19045, Node 24.24.0. D01–D04 (integridade, runtime, ambiente seguro, ACL da pasta) passaram. D05: executável PowerShell verificado, subprocesso saiu com código 1, diagnóstico sanitizado "carregamento_assembly", retorno ausente. Não houve chave real, rede ou inferência.
## Hipótese fundamentada
A preferência PSModuleAutoLoadingPreference=None desabilita carga automática, mas o script V3 invocava Add-Type sem importar Microsoft.PowerShell.Utility. O mecanismo de ACL que passou importa explicitamente o módulo Security pelo caminho de sistema. O diagnóstico categoriza stderr e não fornece o identificador exato da exceção; falta verificar o patch no Windows.
Fontes oficiais: https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.utility/add-type?view=powershell-5.1 ; https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_preference_variables?view=powershell-5.1 ; https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/import-module?view=powershell-5.1 ; https://learn.microsoft.com/en-us/dotnet/api/system.security.cryptography.protecteddata?view=netframework-4.8 .
## Alteração única de compatibilidade
Importação explícita de Microsoft.PowerShell.Utility pelo manifesto sob PSHOME, antes de Add-Type qualificado. Não muda autoload, política de execução, perfil, caminho do PowerShell, DPAPI CurrentUser, entropia, armazenamento ou ACL.
Apenas instrumentação complementar: código de etapa fechado (utility_import, assembly_load, input_decode, dpapi_operation, output_encode etc.) sem divulgar stderr/segredo. Launcher mostra etapa e verificações já concluídas, caso bloqueie.
## Verificação
RED/GREEN para importação explícita, estágio sanitizado e mensagem segura. Regressão Node final 131/131 passou em Linux. Interface V3 e código de frontend permanecem byte a byte; 46 testes de navegador pertencem à versão anterior e não foram repetidos neste patch. Prova nativa e validação de hipótese ainda pendentes.
Não há merge/push, ativação SDD, chave real ou consulta externa. Candidato isolado. O usuário deve repetir apenas Validar-Cofre.cmd. Base privada V3 existente pode ser reutilizada apenas se as verificações ACL passarem; nenhum dado anterior é alterado.
