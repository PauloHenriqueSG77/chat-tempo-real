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
Pages, grátis e sem cartão. Limite honesto: ela conversa entre **abas do
mesmo navegador** (BroadcastChannel), com salas, presença e histórico
local. Pessoas em outros aparelhos **não** se veem na demo; multiusuário
real é o servidor WebSocket deste repositório, rodando local. Hospedar o
servidor de verdade exigiria um serviço com processo ligado (custo ou
conta nova), então a troca foi: demo verificável no ar + código real aqui.

Para testar sozinho, a demo traz **8 perfis fictícios já cadastrados**
(sem senha, sem conta, presença simulada e marcada na tela): Ana (teste)
e Elisa (teste) na sala `dados`; Bruno (teste) e Gabi (teste) em `java`;
Carla (teste) e Felipe (teste) em `geral`; Diego (teste) e Heitor
(teste) em `estudos`. Clicar em um perfil entra rápido na sala dele, que
já abre com mensagens de exemplo marcadas “exemplo / perfil fictício” e
respostas automáticas simuladas (dá para desligar). Presença de verdade
continua sendo só a das abas do mesmo navegador — perfil de teste não é
pessoa conectada, e isso está escrito na própria página.

A demo também tem **cadastro local** e **alertas**, em seções próprias
(Perfis de teste, Criar cadastro, Alertas, Sala). O cadastro fica só no
`localStorage` do navegador — nome, sala favorita e bio, sem servidor e
sem existir em outro aparelho. Senha é opcional e só de demonstração:
guardamos apenas hash SHA-256 com salt, nunca o texto, e a página avisa
para não usar senha real (hash local não protege contra quem tem acesso
ao navegador). Os alertas avisam quando alguém entra ou manda mensagem
em outra aba deste navegador, ou quando um perfil de teste responde:
alerta visual na página, som curto opcional, contador no título da aba
e Notification API com permissão do usuário. Limite honesto: sem
servidor ligado não há push — uso em outro aparelho ou com a página
fechada não alerta; isso exigiria o servidor WebSocket em produção.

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
- Origem cruzada não abre WebSocket; só a própria página conecta.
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

- **Aplica:** nenhum segredo no frontend nem no projeto; apelido/sala/mensagem validados; mensagem exibida com `textContent` e `escapeHtml` testado (XSS); sala isola membros/histórico; origem cruzada não abre WebSocket; rate limit, payload máximo, teto de conexões, heartbeat, lista fechada de arquivos, erro genérico e cabeçalhos de segurança (CSP etc.).
- **Não se aplica / ainda não tem:** login/senha (apelido não é identidade — não é chat privado nem de produção), banco/SQL, upload, pagamento e SSRF (servidor não busca URL de usuário). Histórico em memória some ao reiniciar.
- **Código limpo:** responsabilidades separadas (servidor, WebSocket, salas, validação, rate limit) e testes de integração com clientes reais (8/8).

<sub>oguro</sub>
