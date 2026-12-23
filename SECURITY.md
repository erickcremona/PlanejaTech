# Segurança no IntegraTech

O toolkit orienta operações de desenvolvimento, mas as sessões de IA e os processos de validação possuem as permissões do ambiente em que são executados. Não trate `host_controlled` ou `isolation=unverified` como prova de confinamento. A aprovação de testes locais não garante autorização para publicar, cobrar ou acessar dados privados.

## Antes de usar

- Crie uma cópia própria e mantenha cópia de segurança dos dados importantes. Faça as primeiras provas com dados fictícios.
- Não informe senhas, tokens, chaves, documentos privados ou informações de clientes em prompts, logs, issues, capturas ou pacotes para IA externa. Confira a finalidade, os arquivos e o provedor antes de autorizar uma operação de rede. O scanner detecta padrões conhecidos, não certifica que todo dado está anonimizado.
- Instalações, chamadas externas, gastos e publicação exigem autorização correspondente. Uma assinatura de IA não garante que todas as operações estejam cobertas por sua franquia.

## Relatar uma possível vulnerabilidade

Use a área **Security** do [repositório](https://github.com/erickcremona/IntegraTech) para comunicar privadamente uma vulnerabilidade, se a função **Report a vulnerability** estiver habilitada. Caso não esteja disponível, entre em contato de forma privada com o mantenedor indicado em [AUTHORS.md](AUTHORS.md), sem divulgar detalhes sensíveis em issue pública. Explique:

1. versão/tag ou commit do toolkit, sistema operacional e provedor;
2. a etapa e o comportamento inesperado;
3. reprodução com dados sintéticos e impacto possível;
4. se houve efeito real ou se a condição é apenas uma hipótese.

Não anexe credenciais reais ou dados de terceiros. Se uma chave foi exposta, revogue-a ou rotacione-a pelo provedor e procure o responsável pelo serviço. Remover um arquivo de uma revisão posterior do Git não apaga versões anteriores.

O mantenedor deve confirmar recebimento, reproduzir em ambiente descartável, tratar a causa, testar regressões e coordenar a divulgação após correção. Não existe promessa de prazo de resposta, suporte comercial ou certificação de segurança. Veja a [matriz de capacidades e limites](docs/inicio/confiabilidade.md).
