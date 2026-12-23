---
name: planejatech-worker
description: Use when implementing or maintaining an explicitly approved background processing component in any technology.
---

Leia `docs/arquitetura/base.md`, a decisão arquitetural indicada no estado e docs/inicio/arquitetura-contextual.md. Use também planejatech-aplicacao para aplicar o perfil e a tecnologia aprovados. Um worker é uma capacidade de execução em segundo plano, não uma escolha de framework, linguagem ou camadas. Para legado sem decisão, preserve a estrutura existente e encaminhe avaliação.

Utilize os mecanismos de ciclo de vida, cancelamento, configuração e logging próprios da tecnologia escolhida. Nenhum conector é ativado sem escopo. Valide ciclo de vida e falhas antes de declarar sucesso. Quando houver contratos reais, defina políticas de duplicidade, recuperação e limites com base nesses contratos, sem inventar valores. Não introduza dependências de armazenamento, rede ou autenticação sem necessidade confirmada.
