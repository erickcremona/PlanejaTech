# Catalogo real isolado — plano candidato
- [ ] Teste RED e implementação da prova de persistência e rotação com protetor fictício; wrapper Windows exige DPAPI/ACL, bloqueia Linux.
- [ ] Testar modo restrito do runtime, sessão/autorização/origem, ausência de rotas de geração e perfil, prova antes de aceitar chave.
- [ ] Implementar launcher nativo de prova e consulta, com manifesto e proteção de diretório separado. Bloqueio de TLS desativado. Testar consentimento e falhas em funções puras de composição. Sem chamadas reais no CI local.
- [ ] Tela exclusiva Catálogo online - ensaio técnico; chave somente quando modo live, consentimento claro, atualização manual, remoção. E2E com fixture.
- [ ] Regressão, pacote e evidência. Não declarar prova Windows executada se host Linux.
- Execução: RED/GREEN prova cofre, manifesto, runtime restrito, UI e retorno sanitizado de erros 401/403/429. Regressão final 174/174, sem revisão independente. Pendência: prova cliente Windows e consulta real pelo operador.
