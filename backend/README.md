# API Mente Clara

Na raiz do projeto, execute `npm install`, `npm run db:setup` e `npm run db:start`. O setup aplica migrations novas sem reaplicar as anteriores.

Para testar em uma rede Wi-Fi, inicie a API com `npm run api:lan` e o Metro com `npm start`; celular e computador devem estar na mesma rede local. Para USB, inicie a API com `npm run api:start`, encaminhe a porta 3001 com `adb -s SERIAL reverse tcp:3001 tcp:3001` e inicie o Metro em localhost. O app usa `EXPO_PUBLIC_API_URL=http://127.0.0.1:3001`. Com mais de um Android conectado, informe o serial desejado nos comandos ADB e Expo.

## Chatbot Gemini

O endpoint autenticado `POST /api/chat` recebe até 10 mensagens recentes, cada uma com `role` (`user` ou `assistant`) e `text` de até 1.200 caracteres. Em produção, cadastre `GEMINI_API_KEY` como variável secreta do serviço no Render; localmente, configure-a em `backend/.env`. Crie a chave no [Google AI Studio](https://aistudio.google.com/apikey). `GEMINI_MODEL` é opcional e usa `gemini-3.5-flash-lite` por padrão. A chave permanece no servidor e não deve ser incluída no app. `/health` informa apenas `chatConfigured: true/false`, nunca o valor da chave. Se não houver chave configurada, o endpoint responde com HTTP 503.

As mensagens são enviadas ao Google para gerar respostas. No nível gratuito, o Google informa que pode usar conteúdo enviado para melhorar os produtos; evite enviar dados pessoais ou informações sensíveis. O chat não guarda o histórico no backend. Ele não substitui atendimento profissional ou serviços de emergência. Mensagens que indicam risco de autoagressão recebem orientação fixa para buscar ajuda imediata, SAMU 192 e CVV 188.

## Fluxos

- POST /api/auth/register: name, email, password; retorna user e token.
- POST /api/auth/login: email, password; retorna user e token.
- GET /api/auth/me e GET /api/user/profile: usuario autenticado.
- POST /api/chat: envia mensagens recentes ao Gemini e retorna uma resposta de apoio.
- PUT /api/user/profile: name e email; atualiza somente o usuario autenticado.
- GET /api/friends/code: retorna o código aleatório de amizade da conta autenticada.
- GET /api/friends: lista amizades da conta autenticada, sem expor e-mail ou dados emocionais.
- POST /api/friends: recebe `code` e cria a conexão mútua com a pessoa correspondente.
- DELETE /api/friends/:id: remove a conexão dos dois lados.
- POST /api/auth/logout: invalida a sessao atual no banco.
- POST /api/mood/register: tipo, intensidade (1 a 5), descricao opcional (ate 280 caracteres).
- GET /api/mood/:id: consulta somente registro pertencente ao usuario.
- PUT /api/mood/:id: atualiza registro de humor do proprietario.
- DELETE /api/mood/:id: exclui registro de humor do proprietario.
- GET /api/mood/history?period=week ou month: ultimos 7 ou 30 dias corridos, respectivamente.
- GET /api/user/wellbeing e PUT /api/user/wellbeing: consulta e sincroniza metas, atividades concluidas, desafios diários, pontos, conquistas e preferencia de lembrete da conta. Cada prática e cada desafio diário concedem 10 pontos; o backend calcula o saldo incluindo os pontos acumulados dos desafios.
- GET /health: verifica disponibilidade do banco.
- PUT /api/diary/:id: atualiza prompt opcional e resposta da entrada do usuario autenticado.
- DELETE /api/diary/:id: exclui permanentemente a entrada do usuario autenticado.
- GET /api/data/export: exporta todos os registros de humor e diário da conta autenticada em JSON.
- POST /api/data/restore: restaura um backup `mente-clara-backup-v1` de forma transacional, adicionando até 1.000 registros à conta atual.

Os registros offline enviam um UUID `clientId` estável junto ao cadastro. O backend usa esse UUID como identificador do registro: uma repetição do pedido pelo mesmo usuário devolve o registro já salvo; colisões com registros de outra conta retornam conflito sem revelar os dados. Backups preservam um identificador de origem por usuário para ignorar reimportações repetidas.

Rotas privadas exigem Authorization: Bearer TOKEN.
JWT usa segredo aleatorio local, assinatura HS256, issuer/audience e validade de 7 dias. As sessoes sao verificadas no banco e revogadas no logout.
O aplicativo armazena a sessao com expo-secure-store (armazenamento seguro nativo) e consulta a API ao reabrir. Falha de rede permite repetir; sessao expirada retorna ao login.
Sair da conta requer conexao com a API para confirmar a revogacao. Nao existe renovacao automatica: apos 7 dias e necessario entrar novamente.
Senhas usam bcrypt (custo 12), com limite de 72 bytes para evitar truncamento.
O grafico mostra a intensidade media diaria na data local do celular, nao uma pontuacao de saude mental.

## Banco e dados

A migration 002_humor_sessoes cria o relacionamento entre humor e usuarios e a tabela de sessoes. A migration 007_bem_estar_sync adiciona estado de bem-estar por usuário e identificadores de origem para restauração idempotente. A migration 008_amizades cria códigos pessoais e conexões de amizade. O setup aplica todas as migrations pendentes em ordem.
Se existirem registros antigos sem dono, a migration interrompe sem apagar dados; eles precisam de uma associacao explicita antes de continuar.
As credenciais ficam em backend/.env (ignorado pelo Git). Nao use os arquivos de .local em um repositorio publico.
Dados existentes de usuarios sao preservados.

## Verificacao

- npm test -- --runInBand: validacoes, armazenamento e navegacao das telas (API e armazenamento nativo simulados nos testes de interface).
- npm run api:test: chamadas HTTP reais ao Express com PostgreSQL local; usuarios de teste exclusivos sao removidos ao final.
- npx tsc --noEmit
- npm run lint
- npm run android:usb

O app usa `expo-secure-store` para a sessão e `expo-camera` para leitura de QR. Use uma build de desenvolvimento instalada no aparelho para validar os módulos nativos.

Esta configuracao e para desenvolvimento local. Para publicar a API, configure HTTPS e os segredos do ambiente de hospedagem.

Para o deploy da raiz via Render Blueprint gratuito, `npm ci` instala as dependências do backend e `npm run migrate` aplica, de forma idempotente, os arquivos de `database/migrations` durante o build. Configure `MIGRATION_DATABASE_URL` com a URI administrativa do Supabase (Session pooler), usada apenas no build para criar a role da aplicação e aplicar migrations. Configure `DATABASE_URL` com a URI do pooler para runtime e mantenha `APP_DB_PASSWORD` como segredo da role limitada `mente_clara_app`; a API deriva a conexão limitada e remove essas credenciais administrativas do ambiente do processo após inicializar. A migration não altera a senha de uma role existente, evitando `ALTER ROLE`; mantenha `APP_DB_PASSWORD` igual à senha já definida para `mente_clara_app`. Não use a role limitada em `MIGRATION_DATABASE_URL`, pois migrations precisam de permissão para alterar o schema e conceder acesso às tabelas. A CA pública do Supabase é usada para validar TLS. O serviço recebe `JWT_SECRET` gerado pela Render e escuta no endereço e porta fornecidos pelo ambiente. Como o plano gratuito não oferece comando pre-deploy, as migrations são executadas no build.
