# Plano de implementação — V4
- [ ] OAuth protocol: unit tests for state, PKCE, fixed URLs, callback, signature/issuer/audience/nonce/expiry and granted plan permission, account-specific models, sanitized errors, no fallback.
- [ ] Local store: migration 13, stable host, encrypted profile, explicit account selection, refresh serialization, logout; simulated store only in regular preview. Tests.
- [ ] UI: modality selection (ChatGPT default, API key alternative) in isolated catalog, integration screen for preview; explicit launch consent and account status; usage settings, catalog list and warning, no paid generation. E2E.
- [ ] Verify previous suites, package with Windows runtime and native probe; source checkpoint. Record limitations, no SDD claim, no product release.
- Execução candidata: RED/GREEN de protocolo e store, 141 testes Node e 47 E2E, captura e smoke. Pendente login/catálogo autenticado e prova nativa V4, pareceres formais e ativação de geração.
