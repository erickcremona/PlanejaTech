# Atualização Android sem desinstalar — diagnóstico e proposta
25/12/2026. Base bda70d1d366840afa1ec3667464983d164637cfe.
## Evidência
Os APKs de homologação observados usam o applicationId br.com.planejatech.homologacao e versionCode 65. O build.gradle usa signingConfigs.debug; o runner hospedado é descartável, sem persistência do keystore. Foram lidos os certificados do bloco APK Signature Scheme v2:
- c0bcecd08e1ba0d060c90e3b5fd5da21434071b1: 1c63d90147625278b27628fbb63d5734423edcd199b621c71ff46dc31c47ba63.
- bda70d1d366840afa1ec3667464983d164637cfe: ed86de4c7bb3b73c921f7a74c2184bf8a45518be2a410a572f98b28b079b0fd3; APK sha256 21f5419825cbcfea53a1d1e0132e31653be152736880d61168d233f7fcb14d1d.
O Gradle gera chaves de debug diferentes entre hosts. A chave privada anterior não consta dos artefatos publicados nem do cache de dependências. Chaves não são recuperáveis de certificados públicos; não presumir que a chave antiga existe.
Fonte: https://developer.android.com/studio/publish/app-signing e https://developer.android.com/studio/publish/versioning.
## Proposta
- Confirmar transição de identidade para instalar ao lado do legado e preservar dados antigos sem desinstalação. Os dados do legado não migram automaticamente: armazenamento privado, allowBackup=false, sem exportação/backup integral.
- Usar chave privada de homologação permanente, armazenada secretamente, não versionada, sem fallback debug para distribuição. Fixar identidade e certificado público; aumentar versionCode a cada publicação conjunta.
- Testar PR com chave efêmera restrita ao ensaio, sem promoção. Main usa chave protegida e valida certificado, pacote, versão e atualização de APK pelo Android. Recusar distribuição quando chave ausente, assinatura divergente, versão não crescente, ou evidência de atualização ausente. Nenhuma proteção do Android deve ser desligada.
- Prova em emulador: salvar perfil fictício pela UI na versão de base, instalar nova sem desinstalar/limpar, reabrir e conferir perfil preservado; quando houver release da identidade definitiva, usar APK oficial anterior. Primeira publicação precisa ensaio de duas versões com a nova chave, deixando claro que não atualiza legado.
- Manter web e desktop, CI conjunto, releases imutáveis. Sem publicação na Play Store. Manter dados fictícios.
## Estado
Diagnóstico confirmado. Decisão da identidade e provisionamento seguro da chave aguardados; nenhuma publicação nova.
