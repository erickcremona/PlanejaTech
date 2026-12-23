# Jornada guiada da adoção à produção

**Autorização:** mantenedor em 22/12/2026, pedido para implementar a evolução proposta do fluxo e orientar usuário comum como profissional da área. **Fase:** manutenção do toolkit. Não autoriza criar recursos, publicar produtos adotados nem aceitar riscos em nome do usuário.

## Objetivo e abordagem
A experiência principal é conversa: uma próxima ação clara, decisões explicadas com benefícios/custos/limites, registros e comandos operados pelo agente. Reutilizar SDD, prechecks, release e governança como fontes autoritativas; não criar outro estado ou gate de negócio. A preparação de entrega deve começar cedo, antes do aceite do plano, mas itens futuros não bloqueiam descoberta ou trabalho independente. Alternativa descartada: provisionar nuvem/lojas ou adicionar um motor universal de deploy, pois a stack, destino e permissões dependem de cada produto.

## Entregas e critérios de aceite
1. Painel somente leitura `product-status`: modelo, contexto, aprovação, SDD, planejamento de entrega, homologação e produção; resposta curta e próxima ação em PT-BR, comandos para o agente; distinguir falta de evidência de falha. Não tocar estado nem disparar validações/cobrança.
2. `release-preflight`: estratégia proposta, fatores contextuais (desktop/CLI/web/API/mobile/loja), próximos passos, custos, acesso, dados e operação; separar observação local, plano e pendência. Sem ler segredos ou validar credenciais implicitamente, não provisionar e não bloquear descoberta.
3. Reaproveitar release-engineer para planejar artefato, staging, produção, operação e recuperação. Sem stack/infra imposta; destino local continua único executor automatizado.
4. Artefatos maiores com validação por hash em fluxo e limite explícito. Preservar publicação atômica, sem sobrescrever, lock e recibo de falha; impedir repetição incerta. Revisar compatibilidade, vínculo exato e limites de acesso.
5. Validação pós-distribuição com evidências vinculadas ao contexto, fonte, identidade, versão e artefato; produção depende de homologação do mesmo candidato. Aceites específicos, falho/ausente/obsoleto bloqueiam; recibo manual não prova saúde automaticamente.
6. Exemplo Atendimento: artefato, cópia local, smoke real, homologação e prontidão/publicação local didáticas, com pesquisa/aceite/pareceres explicitamente sintéticos; sem rede/contas/pagamentos.
7. Guias, skill CTO / release-engineer, integração CLI/manifesto e adaptação dos provedores. Testes de regressão, baseline, check, verify e CI Windows/Linux. Não alterar o PR #7 nem os projetos adotados.

## Limites e revisão
Revisão de desenho anterior à implementação: preservar limites, caminho sem links e no-overwrite atômico, bloqueio pós-interrupção, hash limitado por descritor e recibo de staging imutável vinculado à prova; manual é declaração local (não execução certificada); nenhuma mudança em credenciais, risco ou ambiente externo. A revisão final precisa verificar negativos e coerência. A liberação deste incremento do modelo não libera nenhum produto real.
