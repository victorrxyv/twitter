import { initializeApp } from "https://www.gstatic.com/firebasejs/12.12.0/firebase-app.js";
import {
  getAuth,
  connectAuthEmulator,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged
}
from "https://www.gstatic.com/firebasejs/12.12.0/firebase-auth.js";
import {
  getFirestore,
  connectFirestoreEmulator,
  collection,
  addDoc,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp,
  doc,
  setDoc,
  updateDoc,
  writeBatch,
  arrayUnion,
  arrayRemove,
  deleteField
}
from "https://www.gstatic.com/firebasejs/12.12.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyB4YDeZDn6oLfwIFGiEhSS2yFrZEIiNWgM",
  authDomain: "twitter-d8ba9.firebaseapp.com",
  projectId: "twitter-d8ba9",
  storageBucket: "twitter-d8ba9.firebasestorage.app",
  messagingSenderId: "777454510923",
  appId: "1:777454510923:web:6ad40824ce25d6ee29bece"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// Testes locais: quando o site é aberto pelo emulador do Firebase
// (firebase emulators:start, porta 15000), usa o Auth e o Firestore
// locais em vez dos de produção. No GitHub Pages isso nunca acontece.
if (location.port === "15000") {
  connectAuthEmulator(auth, `http://${location.hostname}:19099`, { disableWarnings: true });
  connectFirestoreEmulator(db, location.hostname, 18080);
}

const LIMITE_TWEET = 144;
const USERNAME_VALIDO = /^[A-Za-z0-9_]{1,15}$/;
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

// ══════════════════ ESTADO ══════════════════
let meuUid = null;
let perfis = new Map();          // uid → perfil (coleção "usuarios")
let uidPorUsername = new Map();  // username → uid (para posts antigos, que não guardavam o uid)
let posts = [];                  // todos os posts e retweets, do mais novo para o mais antigo
let carregouPerfis = false;
let carregouPosts = false;
let erroAoCarregar = false;
let cancelarPerfis = null;
let cancelarPosts = null;
let abaFeed = "todos";           // "todos" (Para você) ou "seguindo"
let respondendoA = null;         // post que está sendo respondido no modal
let fotoEditada;                 // undefined = não mexeu; null = remover; string = foto nova
let cadastroEmAndamento = false;
let jaPediuPerfil = false;        // o pedido de completar o perfil já apareceu nesta sessão
const jaExibidos = new Set();    // ids já desenhados (para animar só os novos)

const meuPerfil = () => perfis.get(meuUid);
const ehRetweet = (p) => p.tipo === "retweet";
const ehResposta = (p) => !!p.respostaA;

// ══════════════════ LOGIN / CADASTRO ══════════════════
let modoAtual = "cadastro";

function definirModo(modo) {
  modoAtual = modo;
  const cadastro = modo === "cadastro";
  document.getElementById("campos-cadastro").classList.toggle("oculto", !cadastro);
  document.getElementById("btn-acao").textContent = cadastro ? "Criar conta" : "Entrar";
  document.getElementById("texto-alternar").textContent = cadastro ? "Já tem uma conta?" : "Não tem uma conta?";
  document.getElementById("link-alternar").textContent = cadastro ? "Entrar" : "Criar conta";
  // o navegador sugere uma senha nova no cadastro e a salva no login
  document.getElementById("senha").autocomplete = cadastro ? "new-password" : "current-password";
  document.querySelector(".login-abas").classList.toggle("modo-login", !cadastro);
  for (const [id, ativa] of [["aba-cadastro", cadastro], ["aba-login", !cadastro]]) {
    const aba = document.getElementById(id);
    aba.classList.toggle("ativa", ativa);
    aba.setAttribute("aria-pressed", String(ativa));
  }
  mostrarErroLogin("");
}
window.definirModo = definirModo;

window.alternarModo = function (e) {
  e.preventDefault();
  definirModo(modoAtual === "cadastro" ? "login" : "cadastro");
};

window.alternarSenha = function () {
  const senha = document.getElementById("senha");
  const botao = document.getElementById("btn-ver-senha");
  const mostrar = senha.type === "password";
  senha.type = mostrar ? "text" : "password";
  botao.setAttribute("aria-label", mostrar ? "Esconder senha" : "Mostrar senha");
  botao.replaceChildren(icone(mostrar ? "fa-regular fa-eye-slash" : "fa-regular fa-eye"));
};

function mostrarErroLogin(texto) {
  const erro = document.getElementById("login-erro");
  erro.textContent = texto;
  erro.hidden = !texto;
}

// Mensagens do Firebase traduzidas para algo que a pessoa entenda
function mensagemDeErroAuth(e) {
  const mensagens = {
    "auth/invalid-credential": "Email ou senha incorretos.",
    "auth/wrong-password": "Email ou senha incorretos.",
    "auth/user-not-found": "Email ou senha incorretos.",
    "auth/invalid-email": "Esse email não é válido.",
    "auth/email-already-in-use": "Esse email já tem uma conta. Toque em Entrar.",
    "auth/weak-password": "A senha precisa ter pelo menos 6 caracteres.",
    "auth/missing-password": "Digite a senha.",
    "auth/too-many-requests": "Muitas tentativas seguidas. Espere um pouco e tente de novo.",
    "auth/network-request-failed": "Sem conexão com a internet. Tente de novo."
  };
  return mensagens[e?.code] || "Não deu certo. Tente de novo.";
}

function limparUsername(texto) {
  return texto.trim().replace(/^@+/, "");
}

window.login = async function (evento) {
  evento?.preventDefault();
  const email = document.getElementById("email").value.trim();
  const senha = document.getElementById("senha").value;
  const botao = document.getElementById("btn-acao");
  mostrarErroLogin("");

  if (!email || !senha) {
    mostrarErroLogin("Preencha o email e a senha.");
    return;
  }

  const textoDoBotao = botao.textContent;
  const carregando = (sim) => {
    botao.disabled = sim;
    botao.textContent = sim ? (modoAtual === "login" ? "Entrando…" : "Criando conta…") : textoDoBotao;
  };

  if (modoAtual === "login") {
    carregando(true);
    try {
      await signInWithEmailAndPassword(auth, email, senha);
    } catch (e) {
      mostrarErroLogin(mensagemDeErroAuth(e));
    } finally {
      carregando(false);
    }
    return;
  }

  // ── Modo cadastro: precisa de nome e username ──
  const nome     = document.getElementById("nome").value.trim().slice(0, 50);
  const username = limparUsername(document.getElementById("username").value);

  if (!USERNAME_VALIDO.test(username)) {
    mostrarErroLogin("O nome de usuário precisa ter de 1 a 15 caracteres, só com letras, números ou _.");
    return;
  }

  cadastroEmAndamento = true;
  carregando(true);
  try {
    const cred = await createUserWithEmailAndPassword(auth, email, senha);
    await setDoc(doc(db, "usuarios", cred.user.uid), {
      nome,
      username,
      bio: "",
      seguindo: [],
      criadoEm: serverTimestamp()
    });
  } catch (e) {
    mostrarErroLogin(mensagemDeErroAuth(e));
  } finally {
    cadastroEmAndamento = false;
    carregando(false);
    verificarPerfilCompleto();
  }
};

window.logout = async function () {
  try {
    await signOut(auth);
  } catch (e) {
    alert("Erro ao sair: " + e.message);
  }
};

// ── Observa estado de autenticação ──
onAuthStateChanged(auth, (user) => {
  if (user) {
    meuUid = user.uid;
    mostrarApp();
    iniciarDados();
  } else {
    pararDados();
    meuUid = null;
    // a próxima pessoa que entrar começa no feed, na aba "Para você"
    abaFeed = "todos";
    jaPediuPerfil = false;
    history.replaceState(null, "", location.pathname + location.search);
    mostrarLogin();
  }
});

function mostrarApp() {
  document.getElementById("pagina-login").style.display = "none";
  document.getElementById("pagina-feed").style.display = "block";
  document.getElementById("fab").style.display = "flex";
  render();
}

function mostrarLogin() {
  document.getElementById("pagina-login").style.display = "flex";
  document.getElementById("pagina-feed").style.display = "none";
  document.getElementById("fab").style.display = "none";
  window.fecharModal();
  fecharModalPerfil();
}

// ══════════════════ DADOS EM TEMPO REAL ══════════════════
function iniciarDados() {
  if (cancelarPerfis || cancelarPosts) return;

  cancelarPerfis = onSnapshot(collection(db, "usuarios"), (snap) => {
    perfis = new Map(snap.docs.map(d => [d.id, d.data({ serverTimestamps: "estimate" })]));
    uidPorUsername = new Map();
    for (const [uid, perfil] of perfis) {
      if (perfil.username && !uidPorUsername.has(perfil.username)) uidPorUsername.set(perfil.username, uid);
    }
    carregouPerfis = true;
    atualizarTopo();
    verificarPerfilCompleto();
    render();
  }, erroDeLeitura);

  const q = query(collection(db, "posts"), orderBy("data", "desc"));
  cancelarPosts = onSnapshot(q, (snap) => {
    posts = snap.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }));
    carregouPosts = true;
    render();
  }, erroDeLeitura);
}

function pararDados() {
  if (cancelarPerfis) cancelarPerfis();
  if (cancelarPosts) cancelarPosts();
  cancelarPerfis = cancelarPosts = null;
  perfis = new Map();
  uidPorUsername = new Map();
  posts = [];
  carregouPerfis = carregouPosts = erroAoCarregar = false;
  jaExibidos.clear();
}

function erroDeLeitura(erro) {
  // Ex.: regras do Firestore negando acesso. Os listeners morrem aqui;
  // no próximo login eles são criados de novo.
  console.error("Erro ao carregar os dados:", erro);
  pararDados();
  erroAoCarregar = true;
  render();
}

// ══════════════════ AUTOR DE UM POST ══════════════════
// Posts novos guardam o uid do autor. Os antigos só guardavam nome e @,
// então procuramos o perfil pelo @ para mostrar a foto e o nome atuais.
function autorDe(p) {
  const uid = p.uid || uidPorUsername.get(p.user) || null;
  const perfil = uid ? perfis.get(uid) : null;
  if (perfil) {
    return { uid, nome: perfil.nome || "", username: perfil.username || "", foto: perfil.foto || null };
  }
  return { uid: null, nome: p.nome || "", username: p.user || "", foto: null };
}

function nomeDe(uid) {
  const perfil = perfis.get(uid);
  return perfil ? (perfil.nome || "@" + perfil.username) : "Alguém";
}

// ══════════════════ HELPERS DE DOM ══════════════════
// Tudo que vem do usuário entra como texto (textContent/append), nunca como HTML.
function el(tag, classe, texto) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
}

function icone(classe) {
  const i = el("i", classe);
  i.setAttribute("aria-hidden", "true");
  return i;
}

// Cores das fotos sem imagem: 12 tons diferentes, todos com contraste
// de pelo menos 3,6:1 com a letra branca
const CORES_AVATAR = [
  "#1a8cd8", // azul
  "#4f46e5", // anil
  "#7856ff", // violeta
  "#c026d3", // magenta
  "#db2777", // rosa
  "#c62828", // vermelho
  "#d9580d", // laranja
  "#b45309", // âmbar
  "#4d7c0f", // verde-oliva
  "#008f5d", // verde
  "#0f766e", // verde-azulado
  "#0891b2"  // ciano
];

// Sempre a mesma cor para a mesma pessoa: um hash (FNV-1a) do uid,
// misturado no final para espalhar bem as cores
function corDoAvatar(chave) {
  let h = 2166136261;
  for (const c of chave) {
    h ^= c.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return CORES_AVATAR[(h >>> 0) % CORES_AVATAR.length];
}

// Primeira letra ou número do nome (ou do @), em maiúscula
function inicialDe(pessoa) {
  for (const texto of [pessoa.nome, pessoa.username]) {
    const letra = (texto || "").match(/[\p{L}\p{N}]/u);
    if (letra) return letra[0].toLocaleUpperCase("pt-BR");
  }
  return "?";
}

// pessoa = { uid, nome, username, foto }: mostra a foto ou, sem foto,
// a inicial do nome num círculo colorido
function criarAvatar(pessoa, tamanho = 40) {
  pessoa = pessoa || {};
  const foto = pessoa.foto;
  let avatar;
  if (typeof foto === "string" && foto.startsWith("data:image/")) {
    avatar = el("img", "avatar");
    avatar.src = foto;
    avatar.alt = "";
  } else {
    const inicial = inicialDe(pessoa);
    avatar = el("span", "avatar avatar-letra", inicial);
    avatar.setAttribute("aria-hidden", "true");
    const chave = pessoa.uid || pessoa.username || pessoa.nome || "";
    avatar.style.backgroundColor = inicial === "?" ? "#536471" : corDoAvatar(chave);
  }
  avatar.style.setProperty("--tam", tamanho + "px");
  return avatar;
}

// link para o perfil, ou só um <span> se o autor não tem perfil
function linkPerfil(uid, conteudo, classe) {
  const e = el(uid ? "a" : "span", classe);
  if (uid) e.href = "#/perfil/" + encodeURIComponent(uid);
  e.append(conteudo);
  return e;
}

function aviso(classeIcone, texto) {
  const p = el("p", "feed-vazio");
  p.append(icone(classeIcone), " " + texto);
  return p;
}

function tempoRelativo(data) {
  const segundos = Math.floor((Date.now() - data.getTime()) / 1000);
  if (segundos < 60) return "agora";
  if (segundos < 3600) return Math.floor(segundos / 60) + " min";
  if (segundos < 86400) return Math.floor(segundos / 3600) + " h";
  const texto = `${data.getDate()} de ${MESES[data.getMonth()]}`;
  return data.getFullYear() === new Date().getFullYear() ? texto : `${texto} de ${data.getFullYear()}`;
}

function criarTempo(data, completo = false) {
  const t = el("time", completo ? "post-data" : "post-meta");
  t.dateTime = data.toISOString();
  t.title = data.toLocaleString("pt-BR");
  t.textContent = completo
    ? data.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) + " · " +
      `${data.getDate()} de ${MESES[data.getMonth()]} de ${data.getFullYear()}`
    : tempoRelativo(data);
  return t;
}

// ══════════════════ TELAS ══════════════════
// Rotas pelo # da URL: #/ (feed), #/post/<id> e #/perfil/<uid>, com as abas
// #/perfil/<uid>/retweets e #/perfil/<uid>/respostas
const ABAS_PERFIL = [["posts", "Posts"], ["retweets", "Retweets"], ["respostas", "Respostas"]];

function rotaAtual() {
  const [, tela, id, aba] = location.hash.split("/");
  if (tela === "perfil" && id) {
    const abaValida = ABAS_PERFIL.some(([valor]) => valor === aba) ? aba : "posts";
    return { tela: "perfil", id: decodeURIComponent(id), aba: abaValida };
  }
  if (tela === "post" && id) return { tela: "post", id: decodeURIComponent(id) };
  return { tela: "feed" };
}

window.addEventListener("hashchange", () => {
  render();
  window.scrollTo(0, 0);
});

let telaAnterior = null;

// Anima a entrada da tela quando ela muda (rota ou aba); atualizações de
// dados (curtidas, posts novos) redesenham sem animar a tela inteira
function animarTrocaDeTela(conteudo) {
  const tela = location.hash + "|" + abaFeed;
  if (tela === telaAnterior) return;
  telaAnterior = tela;
  conteudo.classList.remove("trocando");
  void conteudo.offsetWidth; // reinicia a animação
  conteudo.classList.add("trocando");
  clearTimeout(conteudo.timerTroca);
  conteudo.timerTroca = setTimeout(() => conteudo.classList.remove("trocando"), 400);
}

function render() {
  if (!meuUid) return;
  const conteudo = document.getElementById("conteudo");
  if (carregouPerfis && carregouPosts && !erroAoCarregar) animarTrocaDeTela(conteudo);

  if (erroAoCarregar) {
    conteudo.replaceChildren(aviso("fa-solid fa-triangle-exclamation", "Não foi possível carregar os posts. Tente de novo mais tarde."));
    return;
  }
  if (!carregouPerfis || !carregouPosts) {
    conteudo.replaceChildren(aviso("fa-solid fa-spinner fa-spin", "Carregando…"));
    return;
  }

  // dados que vários posts usam: índice por id e número de respostas de cada post
  const ctx = { indice: new Map(posts.map(p => [p.id, p])), respostas: new Map() };
  for (const p of posts) {
    if (p.respostaA) ctx.respostas.set(p.respostaA, (ctx.respostas.get(p.respostaA) || 0) + 1);
  }

  const rota = rotaAtual();
  if (rota.tela === "perfil") renderPerfil(conteudo, rota.id, rota.aba, ctx);
  else if (rota.tela === "post") renderPost(conteudo, rota.id, ctx);
  else renderFeed(conteudo, ctx);
}

function criarLista(itens, ctx) {
  const lista = el("ol", "lista-posts");
  for (const item of itens) {
    const li = criarItemPost(item, ctx);
    if (li) lista.append(li);
  }
  return lista;
}

function criarCabecalho(titulo, subtitulo) {
  const cab = el("div", "cabecalho-view");
  const voltar = el("button", "btn-voltar");
  voltar.type = "button";
  voltar.setAttribute("aria-label", "Voltar");
  voltar.append(icone("fa-solid fa-arrow-left"));
  voltar.addEventListener("click", () => {
    if (history.length > 1) history.back();
    else location.hash = "#/";
  });
  const textos = el("div");
  textos.append(el("h2", null, titulo));
  if (subtitulo) textos.append(el("small", null, subtitulo));
  cab.append(voltar, textos);
  return cab;
}

// ── Feed: abas "Para você" e "Seguindo" ──
function renderFeed(conteudo, ctx) {
  const abas = el("div", "abas");
  for (const [valor, rotulo] of [["todos", "Para você"], ["seguindo", "Seguindo"]]) {
    const aba = el("button", "aba" + (abaFeed === valor ? " ativa" : ""), rotulo);
    aba.type = "button";
    aba.addEventListener("click", () => { abaFeed = valor; render(); });
    abas.append(aba);
  }

  let itens;
  if (abaFeed === "seguindo") {
    // só posts e retweets de quem eu sigo (os meus ficam no meu perfil),
    // sem repetir o mesmo post
    const seguidos = new Set(meuPerfil()?.seguindo || []);
    const mostrados = new Set();
    itens = posts.filter(p => {
      if (ehResposta(p)) return false;
      const quem = ehRetweet(p) ? p.uid : autorDe(p).uid;
      if (!seguidos.has(quem)) return false;
      const original = ehRetweet(p) ? p.originalId : p.id;
      if (mostrados.has(original) || !ctx.indice.has(original)) return false;
      mostrados.add(original);
      return true;
    });
  } else {
    // todos os posts, sem respostas e sem repetir os retweets
    itens = posts.filter(p => !ehResposta(p) && !ehRetweet(p));
  }

  // caixa "O que está acontecendo?" no topo do feed: abre a caixa de postar
  const caixaPostar = el("button", "caixa-postar");
  caixaPostar.type = "button";
  caixaPostar.append(
    criarAvatar({ ...meuPerfil(), uid: meuUid }, 44),
    el("span", "caixa-postar-texto", "O que está acontecendo?"),
    el("span", "caixa-postar-botao", "Postar")
  );
  caixaPostar.addEventListener("click", () => abrirComposer(null));

  if (itens.length === 0) {
    const vazio = abaFeed === "seguindo"
      ? ((meuPerfil()?.seguindo || []).length
          ? "Quem você segue ainda não postou nada."
          : "Você ainda não segue ninguém. Abra o perfil de alguém e toque em Seguir.")
      : "Nenhum post ainda. Seja o primeiro!";
    conteudo.replaceChildren(abas, caixaPostar, aviso("fa-regular fa-face-frown", vazio));
    return;
  }
  conteudo.replaceChildren(abas, caixaPostar, criarLista(itens, ctx));
}

// ── Post aberto, com as respostas ──
function renderPost(conteudo, id, ctx) {
  const cab = criarCabecalho("Post");
  const p = ctx.indice.get(id);
  if (!p || ehRetweet(p)) {
    conteudo.replaceChildren(cab, aviso("fa-regular fa-face-frown", "Este post não existe."));
    return;
  }

  const principal = el("ol", "lista-posts");
  // se for uma resposta, mostra o post respondido logo acima
  if (p.respostaA && ctx.indice.has(p.respostaA)) {
    principal.append(criarItemPost(ctx.indice.get(p.respostaA), ctx));
  }
  principal.append(criarItemPost(p, ctx, { destaque: true }));

  // atalho para responder, como a caixa "Postar sua resposta" do Twitter
  const responder = el("button", "caixa-responder");
  responder.type = "button";
  responder.append(criarAvatar({ ...meuPerfil(), uid: meuUid }, 40), el("span", null, "Postar sua resposta"));
  responder.addEventListener("click", () => abrirComposer(p));

  // respostas da mais antiga para a mais nova
  const respostas = posts.filter(r => r.respostaA === id).reverse();
  conteudo.replaceChildren(cab, principal, responder, criarLista(respostas, ctx));
}

// ── Perfil ──
function renderPerfil(conteudo, uid, abaPerfil, ctx) {
  const perfil = perfis.get(uid);
  if (!perfil) {
    conteudo.replaceChildren(criarCabecalho("Perfil"), aviso("fa-regular fa-face-frown", "Este perfil não existe."));
    return;
  }

  // o que a pessoa escreveu (posts e respostas) e o que ela retuitou,
  // do mais novo para o mais antigo
  const escritos = posts.filter(p => !ehRetweet(p) && autorDe(p).uid === uid);
  const porAba = {
    posts: escritos.filter(p => !ehResposta(p)),
    respostas: escritos.filter(ehResposta),
    retweets: posts.filter(p => ehRetweet(p) && p.uid === uid && ctx.indice.has(p.originalId))
  };
  const quantidade = escritos.length;

  const cab = criarCabecalho(perfil.nome || "@" + perfil.username, `${quantidade} ${quantidade === 1 ? "post" : "posts"}`);

  const secao = el("section", "perfil");
  const info = el("div", "perfil-info");

  const topo = el("div", "perfil-topo");
  topo.append(criarAvatar({ ...perfil, uid }, 134));
  if (uid === meuUid) {
    const editar = el("button", "btn-perfil", "Editar perfil");
    editar.type = "button";
    editar.addEventListener("click", () => abrirEditarPerfil());
    topo.append(editar);
  } else {
    const sigo = (meuPerfil()?.seguindo || []).includes(uid);
    const seguir = el("button", "btn-perfil " + (sigo ? "seguindo" : "seguir"));
    seguir.type = "button";
    seguir.append(el("span", null, sigo ? "Seguindo" : "Seguir"));
    seguir.setAttribute("aria-pressed", String(sigo));
    seguir.addEventListener("click", () => alternarSeguir(uid));
    topo.append(seguir);
  }

  info.append(topo, el("h2", "perfil-nome", perfil.nome || perfil.username), el("p", "perfil-username", "@" + perfil.username));
  if (perfil.bio) info.append(el("p", "perfil-bio", perfil.bio));
  if (perfil.criadoEm?.toDate) {
    const desde = perfil.criadoEm.toDate();
    const entrou = el("p", "perfil-desde");
    entrou.append(icone("fa-regular fa-calendar"), ` Entrou em ${desde.toLocaleDateString("pt-BR", { month: "long", year: "numeric" })}`);
    info.append(entrou);
  }

  const seguindo = (perfil.seguindo || []).filter(x => perfis.has(x)).length;
  let seguidores = 0;
  for (const outro of perfis.values()) {
    if ((outro.seguindo || []).includes(uid)) seguidores++;
  }
  const contagem = el("p", "perfil-contagem");
  const qtdSeguindo = el("span");
  qtdSeguindo.append(el("b", null, String(seguindo)), " Seguindo");
  const qtdSeguidores = el("span");
  qtdSeguidores.append(el("b", null, String(seguidores)), seguidores === 1 ? " Seguidor" : " Seguidores");
  contagem.append(qtdSeguindo, qtdSeguidores);
  info.append(contagem);

  secao.append(el("div", "perfil-capa"), info);

  // abas Posts / Retweets / Respostas: trocam o fim do endereço sem criar
  // uma entrada nova no histórico (o "voltar" continua saindo do perfil)
  const abas = el("div", "abas abas-perfil");
  for (const [valor, rotulo] of ABAS_PERFIL) {
    const aba = el("button", "aba" + (abaPerfil === valor ? " ativa" : ""), rotulo);
    aba.type = "button";
    aba.setAttribute("aria-pressed", String(abaPerfil === valor));
    aba.addEventListener("click", () => {
      if (abaPerfil === valor) return;
      const fim = valor === "posts" ? "" : "/" + valor;
      history.replaceState(null, "", `#/perfil/${encodeURIComponent(uid)}${fim}`);
      render();
    });
    abas.append(aba);
  }

  const itens = porAba[abaPerfil];
  const eu = uid === meuUid;
  const quem = eu ? "Você" : "@" + perfil.username;
  const vazio = {
    posts: `${quem} ainda não postou nada.`,
    retweets: `${quem} ainda não retuitou nada.`,
    respostas: `${quem} ainda não respondeu ninguém.`
  }[abaPerfil];
  const lista = itens.length ? criarLista(itens, ctx) : aviso("fa-regular fa-face-frown", vazio);
  conteudo.replaceChildren(cab, secao, abas, lista);
}

// ── Um post na lista ──
function criarItemPost(entrada, ctx, { destaque = false } = {}) {
  const retweet = ehRetweet(entrada) ? entrada : null;
  const p = retweet ? ctx.indice.get(retweet.originalId) : entrada;
  if (!p) return null;

  const autor = autorDe(p);
  const chave = (retweet || p).id + (destaque ? ":destaque" : "");

  const li = el("li");
  const article = el("article", "post" + (destaque ? " destaque" : ""));
  if (!jaExibidos.has(chave)) {
    jaExibidos.add(chave);
    article.classList.add("entrando");
  }
  if (!destaque) {
    // clicar no post (fora de links e botões) abre o post com as respostas
    article.addEventListener("click", (e) => {
      if (e.target.closest("a, button")) return;
      location.hash = "#/post/" + encodeURIComponent(p.id);
    });
  }

  if (retweet) {
    const contexto = el("p", "post-contexto");
    contexto.append(icone("fa-solid fa-retweet"), " ",
      linkPerfil(retweet.uid, retweet.uid === meuUid ? "Você retweetou" : `${nomeDe(retweet.uid)} retweetou`));
    article.append(contexto);
  }

  const corpo = el("div", "post-corpo");
  corpo.append(linkPerfil(autor.uid, criarAvatar(autor, destaque ? 48 : 40), "post-avatar"));

  const principal = el("div", "post-principal");
  const linha = el("p", "post-user");
  linha.append(
    linkPerfil(autor.uid, autor.nome || autor.username, "post-nome"),
    el("span", "post-username", "@" + autor.username)
  );
  if (!destaque && p.data?.toDate) linha.append(el("span", "post-meta", "·"), criarTempo(p.data.toDate()));
  principal.append(linha);

  if (p.respostaA) {
    const original = ctx.indice.get(p.respostaA);
    const emResposta = el("p", "post-resposta", "Em resposta a ");
    if (original) {
      const link = el("a", null, "@" + autorDe(original).username);
      link.href = "#/post/" + encodeURIComponent(original.id);
      emResposta.append(link);
    } else {
      emResposta.append("um post");
    }
    principal.append(emResposta);
  }

  if (p.texto) principal.append(el("p", "post-texto", p.texto));
  if (typeof p.imagem === "string" && p.imagem.startsWith("data:image/jpeg;base64,")) {
    const img = el("img", "post-imagem");
    img.src = p.imagem;
    img.alt = "Imagem do post";
    img.loading = "lazy";
    // imagem corrompida: some em vez de mostrar o ícone de imagem quebrada
    img.addEventListener("error", () => img.remove());
    img.addEventListener("click", (e) => {
      e.stopPropagation();
      abrirVisor(p.imagem);
    });
    principal.append(img);
  }
  if (destaque && p.data?.toDate) principal.append(criarTempo(p.data.toDate(), true));
  principal.append(criarAcoes(p, ctx));

  corpo.append(principal);
  article.append(corpo);
  li.append(article);
  return li;
}

function criarAcoes(p, ctx) {
  const curtidas = p.curtidoPor || [];
  const retweets = p.retweetadoPor || [];
  const curti = curtidas.includes(meuUid);
  const retweetei = retweets.includes(meuUid);

  const acoes = el("div", "post-acoes");
  acoes.append(
    botaoAcao("responder", "fa-regular fa-comment", ctx.respostas.get(p.id) || 0, null, "Responder", () => abrirComposer(p)),
    botaoAcao("retweetar", "fa-solid fa-retweet", retweets.length, retweetei,
      retweetei ? "Desfazer retweet" : "Retweetar", () => alternarRetweet(p), p.id),
    botaoAcao("curtir", curti ? "fa-solid fa-heart" : "fa-regular fa-heart", curtidas.length, curti,
      curti ? "Descurtir" : "Curtir", () => alternarCurtida(p), p.id)
  );
  return acoes;
}

let acaoRecente = null; // { id, tipo } do último botão tocado, para animar só ele

function botaoAcao(tipo, classeIcone, numero, ativo, rotulo, aoClicar, postId) {
  const botao = el("button", `acao ${tipo}${ativo ? " ativo" : ""}`);
  if (ativo && acaoRecente && acaoRecente.id === postId && acaoRecente.tipo === tipo) {
    botao.classList.add("pulo");
  }
  botao.type = "button";
  botao.title = rotulo;
  botao.setAttribute("aria-label", rotulo);
  if (ativo !== null) botao.setAttribute("aria-pressed", String(ativo));
  botao.append(icone(classeIcone), el("span", null, numero > 0 ? String(numero) : ""));
  botao.addEventListener("click", (e) => {
    e.stopPropagation();
    acaoRecente = { id: postId, tipo };
    clearTimeout(botaoAcao.timer);
    botaoAcao.timer = setTimeout(() => { acaoRecente = null; }, 1500);
    aoClicar();
  });
  return botao;
}

// ══════════════════ AÇÕES ══════════════════
async function alternarCurtida(p) {
  if (faltaPerfil()) return;
  const curti = (p.curtidoPor || []).includes(meuUid);
  try {
    await updateDoc(doc(db, "posts", p.id), {
      curtidoPor: curti ? arrayRemove(meuUid) : arrayUnion(meuUid)
    });
  } catch (e) {
    console.error("Erro ao curtir:", e);
    alert("Não foi possível " + (curti ? "descurtir" : "curtir") + ": " + e.message);
  }
}

// Retweet = um documento "rt_<meu uid>_<post>" + meu uid na lista do post original,
// gravados juntos (writeBatch) para nunca ficarem desencontrados.
async function alternarRetweet(p) {
  if (faltaPerfil()) return;
  const retweetei = (p.retweetadoPor || []).includes(meuUid);
  const refOriginal = doc(db, "posts", p.id);
  const refRetweet = doc(db, "posts", `rt_${meuUid}_${p.id}`);
  const lote = writeBatch(db);

  if (retweetei) {
    lote.delete(refRetweet);
    lote.update(refOriginal, { retweetadoPor: arrayRemove(meuUid) });
  } else {
    lote.set(refRetweet, { tipo: "retweet", uid: meuUid, originalId: p.id, data: serverTimestamp() });
    lote.update(refOriginal, { retweetadoPor: arrayUnion(meuUid) });
  }

  try {
    await lote.commit();
  } catch (e) {
    console.error("Erro ao retuitar:", e);
    alert("Não foi possível " + (retweetei ? "desfazer o retweet" : "retuitar") + ": " + e.message);
  }
}

async function alternarSeguir(uid) {
  if (faltaPerfil()) return;
  const sigo = (meuPerfil()?.seguindo || []).includes(uid);
  try {
    await updateDoc(doc(db, "usuarios", meuUid), {
      seguindo: sigo ? arrayRemove(uid) : arrayUnion(uid)
    });
  } catch (e) {
    console.error("Erro ao seguir:", e);
    alert("Não foi possível " + (sigo ? "deixar de seguir" : "seguir") + ": " + e.message);
  }
}

// ══════════════════ ABRIR E FECHAR MODAIS COM ANIMAÇÃO ══════════════════
function mostrarModal(modal) {
  clearTimeout(modal.timerFechar);
  modal.classList.remove("fechando");
  modal.classList.add("aberto");
}

// toca a animação de saída e só depois esconde
function esconderModal(modal) {
  if (!modal.classList.contains("aberto") || modal.classList.contains("fechando")) return;
  modal.classList.add("fechando");
  modal.timerFechar = setTimeout(() => modal.classList.remove("aberto", "fechando"), 180);
}

// ══════════════════ MODAL DE TWEET / RESPOSTA ══════════════════
window.abrirModal = function () {
  abrirComposer(null);
};

function abrirComposer(post) {
  if (faltaPerfil()) return;
  respondendoA = post;
  const tweet = document.getElementById("tweet");
  const avisoResposta = document.getElementById("respondendo-a");

  if (post) {
    avisoResposta.replaceChildren("Respondendo a ", el("b", null, "@" + autorDe(post).username));
    avisoResposta.hidden = false;
    tweet.placeholder = "Poste sua resposta";
    document.getElementById("titulo-composer").textContent = "Responder";
    document.getElementById("texto-btn-postar").textContent = "Responder";
  } else {
    avisoResposta.hidden = true;
    tweet.placeholder = "O que está acontecendo?";
    document.getElementById("titulo-composer").textContent = "Novo post";
    document.getElementById("texto-btn-postar").textContent = "Publicar";
  }

  mostrarModal(document.getElementById("modal"));
  window.atualizarContador();
  tweet.focus();
  // o rascunho continua lá: o cursor vai para o fim do texto
  tweet.setSelectionRange(tweet.value.length, tweet.value.length);
}

// Ctrl + Enter (ou Cmd + Enter no Mac) publica
document.getElementById("tweet").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    window.postar();
  }
});

window.fecharModal = function () {
  esconderModal(document.getElementById("modal"));
  respondendoA = null;
};

window.fecharModalFora = function (e) {
  if (e.target !== e.currentTarget) return;
  if (e.currentTarget.id === "modal") window.fecharModal();
  else fecharModalPerfil();
};

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  window.fecharVisor();
  window.fecharModal();
  fecharModalPerfil();
});

const AVISAR_A_PARTIR_DE = 20;          // caracteres restantes em que o anel fica amarelo
const VOLTA_DO_ANEL = 2 * Math.PI * 12;  // comprimento do círculo do contador (raio 12)
let enviando = false;
let imagemDoPost = null; // data URL JPEG da imagem escolhida, ou null

// Atualiza a altura da caixa, o anel do contador e o botão Publicar
window.atualizarContador = function () {
  const tweet = document.getElementById("tweet");
  const len = tweet.value.length;
  const restantes = LIMITE_TWEET - len;

  // a caixa cresce junto com o texto
  tweet.style.height = "auto";
  tweet.style.height = tweet.scrollHeight + "px";

  const contador = document.getElementById("contador");
  contador.hidden = len === 0;
  contador.classList.toggle("perto", restantes <= AVISAR_A_PARTIR_DE);
  contador.classList.toggle("limite", restantes <= 0);
  document.getElementById("contador-progresso").style.strokeDashoffset =
    String(VOLTA_DO_ANEL * (1 - Math.min(len, LIMITE_TWEET) / LIMITE_TWEET));
  document.getElementById("contador-num").textContent =
    restantes <= AVISAR_A_PARTIR_DE ? String(restantes) : "";
  document.getElementById("contador-leitor").textContent =
    restantes <= AVISAR_A_PARTIR_DE ? `${restantes} caracteres restantes` : "";

  document.getElementById("btn-postar").disabled = enviando || (tweet.value.trim() === "" && !imagemDoPost);
};

window.postar = async function () {
  const texto = document.getElementById("tweet").value.trim();

  if ((!texto && !imagemDoPost) || enviando) return;
  if (!auth.currentUser) {
    alert("Faça login primeiro!");
    return;
  }

  const novo = {
    tipo: "post",
    uid: meuUid,
    texto,
    data: serverTimestamp(),
    curtidoPor: [],
    retweetadoPor: []
  };
  if (respondendoA) novo.respostaA = respondendoA.id;
  if (imagemDoPost) novo.imagem = imagemDoPost;

  // Desativa o botão enquanto envia, para não publicar duas vezes
  enviando = true;
  window.atualizarContador();

  try {
    await addDoc(collection(db, "posts"), novo);
    document.getElementById("tweet").value = "";
    window.removerImagem();
    window.fecharModal();
    // a aba "Seguindo" não mostra os próprios posts: vai para "Para você",
    // onde o post novo aparece no topo
    if (!novo.respostaA && rotaAtual().tela === "feed" && abaFeed === "seguindo") {
      abaFeed = "todos";
      render();
      window.scrollTo(0, 0);
    }
  } catch (e) {
    console.error("Erro ao publicar:", e);
    alert("Não foi possível publicar: " + e.message);
  } finally {
    enviando = false;
    window.atualizarContador();
  }
};

// ══════════════════ LER IMAGENS ESCOLHIDAS ══════════════════
// Algumas galerias de celular (ex.: Google Fotos) entregam o arquivo sem tipo;
// só recusa quando o tipo existe e não é de imagem
function pareceImagem(arquivo) {
  return !arquivo.type || arquivo.type.startsWith("image/");
}

function ehHeic(arquivo) {
  return /hei[cf]/i.test(arquivo.type) || /\.hei[cf]$/i.test(arquivo.name);
}

// Abre a imagem para desenhar num canvas. Tenta createImageBitmap e, se falhar
// (fotos muito grandes, HEIC, navegadores antigos), usa um <img>, que o navegador
// decodifica do jeito dele. Devolve { fonte, largura, altura, fechar }.
async function abrirImagem(arquivo) {
  try {
    const bitmap = await createImageBitmap(arquivo);
    return { fonte: bitmap, largura: bitmap.width, altura: bitmap.height, fechar: () => bitmap.close?.() };
  } catch (erroBitmap) {
    console.warn("createImageBitmap falhou, tentando <img>:", erroBitmap);
  }
  const url = URL.createObjectURL(arquivo);
  const img = new Image();
  try {
    img.src = url;
    await img.decode();
  } catch (erro) {
    URL.revokeObjectURL(url);
    throw erro;
  }
  return { fonte: img, largura: img.naturalWidth, altura: img.naturalHeight, fechar: () => URL.revokeObjectURL(url) };
}

function mensagemErroImagem(arquivo) {
  return ehHeic(arquivo)
    ? "Este navegador não abre fotos HEIC. No iPhone, use Ajustes › Câmera › Formatos › Mais compatível, ou envie um print da foto."
    : "Não foi possível usar essa imagem. Tente uma foto JPG ou PNG.";
}

// ══════════════════ IMAGEM NO POST ══════════════════
// Sem o Firebase Storage (exige o plano pago Blaze), a imagem vai dentro do
// próprio post, reduzida para no máximo 1080px e uns 300 KB
const LADO_MAXIMO_IMAGEM = 1080;
const TAMANHO_MAXIMO_IMAGEM = 400000; // caracteres do data URL (as regras aceitam até 500 mil)

async function reduzirImagem(arquivo) {
  const imagem = await abrirImagem(arquivo);
  let escala = Math.min(1, LADO_MAXIMO_IMAGEM / Math.max(imagem.largura, imagem.altura));
  try {
    // tenta qualidades menores e, se não bastar, diminui o tamanho
    for (let tentativa = 0; tentativa < 4; tentativa++) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(imagem.largura * escala));
      canvas.height = Math.max(1, Math.round(imagem.altura * escala));
      const contexto = canvas.getContext("2d");
      contexto.fillStyle = "#ffffff"; // fundo para imagens com transparência
      contexto.fillRect(0, 0, canvas.width, canvas.height);
      contexto.drawImage(imagem.fonte, 0, 0, canvas.width, canvas.height);
      for (const qualidade of [0.82, 0.7, 0.55]) {
        const url = canvas.toDataURL("image/jpeg", qualidade);
        if (url.length <= TAMANHO_MAXIMO_IMAGEM) return url;
      }
      escala *= 0.7;
    }
  } finally {
    imagem.fechar();
  }
  throw new Error("Imagem grande demais mesmo depois de reduzida");
}

window.escolherImagem = async function (e) {
  const arquivo = e.target.files[0];
  e.target.value = "";
  if (!arquivo) return;
  if (!pareceImagem(arquivo)) {
    alert("Escolha um arquivo de imagem.");
    return;
  }
  try {
    imagemDoPost = await reduzirImagem(arquivo);
    document.getElementById("previa-img").src = imagemDoPost;
    document.getElementById("previa-imagem").hidden = false;
  } catch (erro) {
    console.error("Erro ao abrir a imagem:", erro);
    alert(mensagemErroImagem(arquivo));
  }
  window.atualizarContador();
};

window.removerImagem = function () {
  imagemDoPost = null;
  document.getElementById("previa-imagem").hidden = true;
  document.getElementById("previa-img").removeAttribute("src");
  window.atualizarContador();
};

// visor: a imagem em tela cheia
function abrirVisor(src) {
  document.getElementById("visor-img").src = src;
  mostrarModal(document.getElementById("visor-imagem"));
}

window.fecharVisor = function () {
  esconderModal(document.getElementById("visor-imagem"));
};

// ══════════════════ TOPO E PERFIL DO USUÁRIO LOGADO ══════════════════
function atualizarTopo() {
  const perfil = meuPerfil();
  const link = document.getElementById("link-meu-perfil");
  link.href = "#/perfil/" + encodeURIComponent(meuUid);
  link.replaceChildren(criarAvatar({ ...perfil, uid: meuUid }, 34));

  // foto e nome na caixa de postar
  document.getElementById("composer-avatar").replaceChildren(criarAvatar({ ...perfil, uid: meuUid }, 44));
  const quem = document.getElementById("usuario-logado");
  if (perfil) {
    quem.replaceChildren(el("b", null, perfil.nome || perfil.username), el("span", null, " @" + perfil.username));
  } else {
    quem.replaceChildren();
  }
}

// Contas criadas enquanto o banco estava bloqueado ficaram sem perfil:
// pede para completar uma vez ao entrar (dá para fechar no X) e de novo
// quando a pessoa tenta postar, responder ou seguir.
function verificarPerfilCompleto() {
  if (!meuUid || !carregouPerfis || cadastroEmAndamento) return;
  const modal = document.getElementById("modal-perfil");
  if (!meuPerfil()) {
    if (!jaPediuPerfil && !modal.classList.contains("aberto")) {
      jaPediuPerfil = true;
      abrirEditarPerfil(true);
    }
  } else if (modal.dataset.completar) {
    fecharModalPerfil();
  }
}

// true (e abre o pedido de perfil) se a pessoa ainda não tem perfil salvo
function faltaPerfil() {
  if (!carregouPerfis || meuPerfil()) return false;
  abrirEditarPerfil(true);
  return true;
}

function abrirEditarPerfil(completar = false) {
  const perfil = meuPerfil() || {};
  document.getElementById("edit-nome").value = perfil.nome || "";
  document.getElementById("edit-username").value = perfil.username || "";
  document.getElementById("edit-bio").value = perfil.bio || "";
  fotoEditada = undefined;
  mostrarPreviewFoto(perfil.foto);

  const modal = document.getElementById("modal-perfil");
  modal.dataset.completar = completar ? "1" : "";
  document.getElementById("aviso-perfil").hidden = !completar;
  mostrarModal(modal);
  document.getElementById("edit-nome").focus();
}

function fecharModalPerfil() {
  const modal = document.getElementById("modal-perfil");
  esconderModal(modal);
  modal.dataset.completar = "";
}
window.fecharModalPerfil = fecharModalPerfil;

let fotoNaPrevia = null;

function mostrarPreviewFoto(foto) {
  fotoNaPrevia = foto || null;
  const pessoa = {
    uid: meuUid,
    foto: fotoNaPrevia,
    nome: document.getElementById("edit-nome").value,
    username: document.getElementById("edit-username").value
  };
  document.getElementById("preview-foto").replaceChildren(criarAvatar(pessoa, 80));
  document.getElementById("btn-remover-foto").hidden = !fotoNaPrevia;
}

// sem foto, a prévia acompanha a inicial enquanto a pessoa digita o nome
for (const id of ["edit-nome", "edit-username"]) {
  document.getElementById(id).addEventListener("input", () => {
    if (!fotoNaPrevia) mostrarPreviewFoto(null);
  });
}

window.escolherFoto = async function (e) {
  const arquivo = e.target.files[0];
  e.target.value = "";
  if (!arquivo) return;
  if (!pareceImagem(arquivo)) {
    alert("Escolha um arquivo de imagem.");
    return;
  }
  try {
    fotoEditada = await reduzirFoto(arquivo);
    mostrarPreviewFoto(fotoEditada);
  } catch (erro) {
    console.error("Erro ao abrir a foto:", erro);
    alert(mensagemErroImagem(arquivo));
  }
};

window.removerFoto = function () {
  fotoEditada = null;
  mostrarPreviewFoto(null);
};

// Recorta a foto no centro, reduz para 256×256 e converte para JPEG.
// Fica com uns 20–40 KB e é guardada no próprio perfil no Firestore
// (o Firebase Storage exigiria o plano pago Blaze).
async function reduzirFoto(arquivo) {
  const imagem = await abrirImagem(arquivo);
  const lado = Math.min(imagem.largura, imagem.altura);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const contexto = canvas.getContext("2d");
  contexto.fillStyle = "#ffffff"; // fundo para imagens com transparência
  contexto.fillRect(0, 0, 256, 256);
  contexto.drawImage(imagem.fonte, (imagem.largura - lado) / 2, (imagem.altura - lado) / 2, lado, lado, 0, 0, 256, 256);
  imagem.fechar();

  for (const qualidade of [0.85, 0.7, 0.5]) {
    const url = canvas.toDataURL("image/jpeg", qualidade);
    if (url.length <= 150000) return url;
  }
  throw new Error("Foto grande demais mesmo depois de reduzida");
}

window.salvarPerfil = async function () {
  const nome = document.getElementById("edit-nome").value.trim().slice(0, 50);
  const username = limparUsername(document.getElementById("edit-username").value);
  const bio = document.getElementById("edit-bio").value.trim().slice(0, 160);

  if (!USERNAME_VALIDO.test(username)) {
    alert("O @username precisa ter de 1 a 15 caracteres, só com letras, números ou _");
    return;
  }

  // o email não precisa ficar no perfil, que qualquer pessoa logada consegue ler
  const dados = { nome, username, bio, email: deleteField() };
  if (fotoEditada !== undefined) dados.foto = fotoEditada === null ? deleteField() : fotoEditada;
  if (!meuPerfil()) {
    dados.seguindo = [];
    dados.criadoEm = serverTimestamp();
  }

  const botao = document.getElementById("btn-salvar-perfil");
  botao.disabled = true;
  try {
    await setDoc(doc(db, "usuarios", meuUid), dados, { merge: true });
    fecharModalPerfil();
  } catch (e) {
    console.error("Erro ao salvar o perfil:", e);
    alert("Não foi possível salvar o perfil: " + e.message);
  } finally {
    botao.disabled = false;
  }
};
