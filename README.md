# Chat em tempo real

Projeto de estudo do portfólio de **Paulo Henrique ツ**: chat com WebSocket,
salas, usuários online e histórico recente, usando só os módulos nativos
do Node.js — sem dependência externa.

## O que funciona

- Entrar com apelido em uma sala (`geral`, `dados`, `java`, `estudos` ou outra).
- Ver quem está online na sala, em tempo real.
- Enviar e receber mensagens sem recarregar a página.
- Receber o histórico recente ao entrar (últimas 100 mensagens da sala).
- Trocar de sala sem reconectar; aviso quando alguém entra ou sai.
- Reconectar pelo botão **Entrar** se a conexão cair.

## Demo hospedada

**https://paulohenriquesg77.github.io/chat/** — página estática no GitHub
Pages, grátis e sem cartão, no estilo dos mensageiros corporativos: barra
lateral com lista de conversas, busca, avatares com iniciais, presença e
conversa aberta ao lado; no celular, lista e conversa alternam com botão
de voltar.

São seis conversas individuais — Carla, Felipe, Ana, Bruno, Elisa e Gabi
(todos perfis fictícios) — e três grupos: Equipe de Dados, Backend Java e
Geral da operação. Carla e Felipe ficam **online em destaque**. Cada
mensagem enviada recebe resposta do chatbot daquela conversa, com
contexto simples por palavra-chave (estoque, SQL, Power BI, Java,
segurança…); nos grupos, dois membros respondem em sequência, com
indicador de digitando. A navbar traz **Cadastro** e **Informações
importantes** em modal.

Limite honesto, escrito no modal: os perfis são chatbots fictícios
rodando nesta página e o cadastro é só o nome salvo neste navegador.
A página já tenta conectar no servidor WebSocket real quando ele está
configurado (selo “Tempo real conectado” no topo e conversa “Sala
geral · tempo real”); sem servidor respondendo, ela cai de volta para
os chatbots automaticamente, sem fingir conexão.

## Hospedar o servidor de verdade (grátis, falta só a conta)

O código está pronto para Render ou Railway; **falta criar a conta**
(grátis, sem cartão no plano free do Render) e conectar este
repositório. Nenhuma conta foi criada por mim.

**Render (recomendado):**

1. Criar conta em render.com com o GitHub.
2. **New → Blueprint**, escolher o repositório `chat-tempo-real`.
   O `render.yaml` já define serviço web free, `npm start`,
   health check em `/health` e `ALLOWED_ORIGINS` do portfólio.
3. Aguardar o deploy e copiar a URL, algo como
   `https://chat-tempo-real.onrender.com`.
4. Testar: abrir `https://chat-tempo-real.onrender.com/health`
   (responde `{"ok":true,...}`) e depois o chat com
   `https://paulohenriquesg77.github.io/chat/?ws=wss://chat-tempo-real.onrender.com/ws`.
5. Funcionando, preencher `DEFAULT_WS_URL` no `app.js` da página do
   portfólio com esse `wss://.../ws` para todo visitante conectar.

**Railway:** New Project → Deploy from GitHub repo; o `Dockerfile`
deste repositório é detectado, a plataforma injeta `PORT` e basta
definir `ALLOWED_ORIGINS=https://paulohenriquesg77.github.io`.

Detalhes do preparo: servidor ouve na `PORT` do ambiente em
`0.0.0.0`, CORS e origem do WebSocket só para
`https://paulohenriquesg77.github.io` (configurável em
`ALLOWED_ORIGINS`, sem curinga), `/health` para a plataforma e
fallback para chatbots na página se o servidor estiver dormindo ou
fora do ar. No plano free o serviço dorme sem uso e a primeira
conexão pode demorar cerca de um minuto para acordar — limite do
grátis, declarado.

## Como rodar

Requer Node.js 18 ou mais novo.

```bash
npm test
npm start
```

Depois abra `http://127.0.0.1:3000` em duas abas ou navegadores, entre com
apelidos diferentes na mesma sala e converse.

Para ouvir em outro endereço/porta:

```bash
HOST=0.0.0.0 PORT=3000 npm start
```

> Abrir para a rede local expõe um chat **sem login**. Use só em rede
> própria e para estudo.

## Como está organizado

| Arquivo | Responsabilidade |
|---|---|
| `src/server.js` | HTTP, arquivos públicos, regras de join/mensagem/presença |
| `src/websocket.js` | Handshake e frames WebSocket (RFC 6455) |
| `src/chat-rooms.js` | Salas, membros online e histórico em memória |
| `src/validation.js` | Validação de apelido, sala e mensagem; escape HTML |
| `src/rate-limit.js` | Limite de mensagens por conexão |
| `public/` | Página, estilo e cliente do navegador |
| `test/chat.test.js` | Testes unitários e de integração |

## Decisões e limites honestos

- **Histórico em memória**: simples e sem gravar conversa em disco, mas
  some ao reiniciar o servidor e não escala para várias instâncias.
  O próximo passo natural seria SQLite com consultas parametrizadas.
- **Sem login**: apelido é só nome de exibição. Qualquer pessoa pode usar
  qualquer apelido, então isto **não** é chat privado nem de produção.
- **WebSocket na mão**: implementar o protocolo ensina como ele funciona,
  mas em produção uma biblioteca mantida (como `ws`) seria a escolha certa.
- **Deploy público é demo local**: a página hospedada conversa só entre
  abas do mesmo navegador; o servidor multiusuário roda local, sem custo
  de nuvem. Não afirmar o contrário em nenhum lugar.

## Segurança aplicada

Critérios definidos para todos os projetos do portfólio:

- Nenhum segredo no frontend; não há chave nem senha no projeto.
- Apelido, sala e mensagem validados por tipo, tamanho e formato.
- Mensagem de usuário é dado, nunca ordem nem HTML: a página exibe com
  `textContent` e há `escapeHtml` testado como segunda barreira (XSS).
- Sala isola membros e histórico; quem não entrou não recebe mensagem.
- Origem cruzada só abre WebSocket se estiver em `ALLOWED_ORIGINS` (portfólio); CORS sem curinga.
- Limite de 20 eventos a cada 10 segundos por conexão, payload máximo de
  16 KB, teto de conexões e heartbeat para encerrar conexão morta.
- HTTP serve uma lista fechada de arquivos (sem caminho livre nem rota
  administrativa) e responde erro genérico, sem detalhe interno.
- Cabeçalhos `Content-Security-Policy`, `X-Content-Type-Options`,
  `X-Frame-Options` e `Referrer-Policy` em todas as respostas.

## Testes

`npm test` roda a suíte com o test runner nativo do Node: validação,
escape HTML, rate limit, isolamento de salas, teto de histórico, frames
WebSocket e integração completa com clientes reais (join, presença,
mensagem, histórico, erro genérico e limite de flood).

---

## Parâmetros de segurança e código limpo

Regra permanente dos meus projetos (definida em 30/12/2026): revisar antes de publicar — nenhum segredo no frontend, entradas validadas, consultas parametrizadas, saída escapada contra XSS, permissão conferida em acesso por id (IDOR/BOLA), servidor sem chamar endereço arbitrário (SSRF), senha só com hash forte e salt, limite contra abuso de requisições, rotas administrativas sem exposição/enumeração e erro genérico para o usuário. Código limpo: nomes claros, funções pequenas com uma responsabilidade, erro explícito, testes das regras e refatoração sem mudar comportamento. Abaixo, o que se aplica **neste** projeto — sem afirmar proteção que ele não tem.

- **Aplica:** nenhum segredo no frontend nem no projeto; apelido/sala/mensagem validados; mensagem exibida com `textContent` e `escapeHtml` testado (XSS); sala isola membros/histórico; origem cruzada fora da lista permitida não abre WebSocket; rate limit, payload máximo, teto de conexões, heartbeat, lista fechada de arquivos, erro genérico e cabeçalhos de segurança (CSP etc.).
- **Não se aplica / ainda não tem:** login/senha (apelido não é identidade — não é chat privado nem de produção), banco/SQL, upload, pagamento e SSRF (servidor não busca URL de usuário). Histórico em memória some ao reiniciar.
- **Código limpo:** responsabilidades separadas (servidor, WebSocket, salas, validação, rate limit) e testes de integração com clientes reais (9/9, incluindo CORS/origem).

<sub>oguro</sub>
