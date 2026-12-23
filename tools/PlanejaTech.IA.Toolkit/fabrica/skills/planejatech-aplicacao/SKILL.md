---
name: planejatech-aplicacao
description: Use when implementing an application or service using the technology and architecture approved for its product.
---

Leia project.json, SOLUTION_CONTEXT.md e docs/arquitetura/base.md. A tecnologia e a apresentação são decisões do produto, não atributos predefinidos do toolkit. Consulte a tecnologia aprovada antes de implementar. Execute precheck business antes de implementar funcionalidades.

Carregue também a skill `ponytail` para aplicar engenharia enxuta: menor solução completa e segura, respeitando requisitos, arquitetura aprovada e validações do plano. Ela complementa esta skill; não reduz escopo aprovado nem remove controles.

Se a decisão aprovada contiver interface, consulte ui-status e encaminhe o trabalho de UI a ui-engineer conforme o catálogo; preserve o backend e use a especialização registrada, sem escolher frontend por menção textual. Perfil ausente ou divergente bloqueia a implementação de interface.

Apenas se o produto exigir processamento em segundo plano, consulte a skill `planejatech-worker`. Não introduza um serviço de background por padrão.

Obtenha casos de uso, regras e aceite do contexto/plano. Leia a decisão arquitetural indicada no estado e docs/inicio/arquitetura-contextual.md. Aplique o perfil aprovado:

| Perfil | Regra de implementação |
|---|---|
| simple-application | Uma aplicação ou unidade executável; organize responsabilidades conforme necessário, sem impor projetos, camadas ou mecanismo de injeção de dependências. |
| modular-monolith | Módulos com contratos públicos, implementação interna e dependências somente nos contratos declarados. Composição pelas fachadas aprovadas. |
| layered-monolith | Domínio independente, aplicação orquestra e adaptadores nas fronteiras; organização e composição seguem a arquitetura aprovada, sem nomes de pastas obrigatórios. |
| Legado sem decisão gerenciada | Preserve e analise a estrutura existente; solicite avaliação antes de propor mudança material. |

O nome da apresentação não escolhe camadas. Mudança de perfil segue migração aprovada e SDD, nunca a reaplicação do gerador. Não adicionar banco, autenticação, integração ou mensageria sem necessidade confirmada.

Valide a fase aprovada com testes relevantes e, quando aplicável, a execução e o ciclo de vida do produto. Para mudar apresentação ou arquitetura materialmente, documente a decisão e obtenha o aceite aplicável. Não confunda compilação com validação funcional.
