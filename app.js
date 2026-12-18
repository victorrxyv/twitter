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

window.alternarModo = function (e) {
  e.preventDefault();
  const campos  = document.getElementById("campos-cadastro");
  const btnAcao = document.getElementById("btn-acao");
  const link    = document.getElementById("link-alternar");
  const titulo  = document.querySelector(".login-box h1");
  const hint    = document.querySelector(".login-hint");

  if (modoAtual === "cadastro") {
    modoAtual = "login";
    campos.classList.add("oculto");
    btnAcao.textContent = "Entrar";
    link.textContent    = "Criar conta";
    titulo.innerHTML    = "Entrar no <i>Shaolean Hub</i>";
    hint.childNodes[0].textContent = "Não tem uma conta? ";
  } else {
    modoAtual = "cadastro";
    campos.classList.remove("oculto");
    btnAcao.textContent = "Cadastrar";
    link.textContent    = "Entrar";
    titulo.innerHTML    = "Criar conta no <i>Shaolean Hub</i>";
    hint.childNodes[0].textContent = "Já tem uma conta? ";
  }
};

function limparUsername(texto) {
  return texto.trim().replace(/^@+/, "");
}

window.login = async function () {
  const email = document.getElementById("email").value.trim();
  const senha = document.getElementById("senha").value;

  if (!email || !senha) {
    alert("Preencha email e senha!");
    return;
  }

  if (modoAtual === "login") {
    try {
      await signInWithEmailAndPassword(auth, email, senha);
    } catch (e) {
      alert("Erro: " + e.message);
    }
    return;
  }

  // ── Modo cadastro: precisa de nome e username ──
  const nome     = document.getElementById("nome").value.trim().slice(0, 50);
  const username = limparUsername(document.getElementById("username").value);

  if (!USERNAME_VALIDO.test(username)) {
    alert("O @username precisa ter de 1 a 15 caracteres, só com letras, números ou _");
    return;
  }

  cadastroEmAndamento = true;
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
    alert("Erro: " + e.message);
  } finally {
    cadastroEmAndamento = false;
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

function criarAvatar(foto, tamanho = 40) {
  let avatar;
  if (typeof foto === "string" && foto.startsWith("data:image/")) {
    avatar = el("img", "avatar");
    avatar.src = foto;
    avatar.alt = "";
  } else {
    avatar = el("span", "avatar avatar-icone");
    avatar.append(icone("fa-solid fa-circle-user"));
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
// Rotas pelo # da URL: #/ (feed), #/perfil/<uid>, #/post/<id>
function rotaAtual() {
  const [, tela, id] = location.hash.split("/");
  if (tela === "perfil" && id) return { tela: "perfil", id: decodeURIComponent(id) };
  if (tela === "post" && id) return { tela: "post", id: decodeURIComponent(id) };
  return { tela: "feed" };
}

window.addEventListener("hashchange", () => {
  render();
  window.scrollTo(0, 0);
});

function render() {
  if (!meuUid) return;
  const conteudo = document.getElementById("conteudo");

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
  if (rota.tela === "perfil") renderPerfil(conteudo, rota.id, ctx);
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
    // posts e retweets de quem eu sigo (e meus), sem repetir o mesmo post
    const seguidos = new Set(meuPerfil()?.seguindo || []);
    const mostrados = new Set();
    itens = posts.filter(p => {
      if (ehResposta(p)) return false;
      const quem = ehRetweet(p) ? p.uid : autorDe(p).uid;
      if (quem !== meuUid && !seguidos.has(quem)) return false;
      const original = ehRetweet(p) ? p.originalId : p.id;
      if (mostrados.has(original) || !ctx.indice.has(original)) return false;
      mostrados.add(original);
      return true;
    });
  } else {
    // todos os posts, sem respostas e sem repetir os retweets
    itens = posts.filter(p => !ehResposta(p) && !ehRetweet(p));
  }

  if (itens.length === 0) {
    const vazio = abaFeed === "seguindo"
      ? ((meuPerfil()?.seguindo || []).length
          ? "Quem você segue ainda não postou nada."
          : "Você ainda não segue ninguém. Abra o perfil de alguém e toque em Seguir.")
      : "Nenhum post ainda. Seja o primeiro!";
    conteudo.replaceChildren(abas, aviso("fa-regular fa-face-frown", vazio));
    return;
  }
  conteudo.replaceChildren(abas, criarLista(itens, ctx));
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
  responder.append(criarAvatar(meuPerfil()?.foto, 40), el("span", null, "Postar sua resposta"));
  responder.addEventListener("click", () => abrirComposer(p));

  // respostas da mais antiga para a mais nova
  const respostas = posts.filter(r => r.respostaA === id).reverse();
  conteudo.replaceChildren(cab, principal, responder, criarLista(respostas, ctx));
}

// ── Perfil ──
function renderPerfil(conteudo, uid, ctx) {
  const perfil = perfis.get(uid);
  if (!perfil) {
    conteudo.replaceChildren(criarCabecalho("Perfil"), aviso("fa-regular fa-face-frown", "Este perfil não existe."));
    return;
  }

  // posts, respostas e retweets da pessoa, do mais novo para o mais antigo
  const daPessoa = posts.filter(p => ehRetweet(p)
    ? p.uid === uid && ctx.indice.has(p.originalId)
    : autorDe(p).uid === uid);
  const quantidade = daPessoa.filter(p => !ehRetweet(p)).length;

  const cab = criarCabecalho(perfil.nome || "@" + perfil.username, `${quantidade} ${quantidade === 1 ? "post" : "posts"}`);

  const secao = el("section", "perfil");
  const info = el("div", "perfil-info");

  const topo = el("div", "perfil-topo");
  topo.append(criarAvatar(perfil.foto, 134));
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

  const lista = daPessoa.length
    ? criarLista(daPessoa, ctx)
    : aviso("fa-regular fa-face-frown", uid === meuUid ? "Você ainda não postou nada." : "Nenhum post ainda.");
  conteudo.replaceChildren(cab, secao, lista);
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
  corpo.append(linkPerfil(autor.uid, criarAvatar(autor.foto, destaque ? 48 : 40), "post-avatar"));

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

  principal.append(el("p", "post-texto", p.texto ?? ""));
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
      retweetei ? "Desfazer retweet" : "Retweetar", () => alternarRetweet(p)),
    botaoAcao("curtir", curti ? "fa-solid fa-heart" : "fa-regular fa-heart", curtidas.length, curti,
      curti ? "Descurtir" : "Curtir", () => alternarCurtida(p))
  );
  return acoes;
}

function botaoAcao(tipo, classeIcone, numero, ativo, rotulo, aoClicar) {
  const botao = el("button", `acao ${tipo}${ativo ? " ativo" : ""}`);
  botao.type = "button";
  botao.title = rotulo;
  botao.setAttribute("aria-label", rotulo);
  if (ativo !== null) botao.setAttribute("aria-pressed", String(ativo));
  botao.append(icone(classeIcone), el("span", null, numero > 0 ? String(numero) : ""));
  botao.addEventListener("click", (e) => {
    e.stopPropagation();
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
    document.getElementById("texto-btn-postar").textContent = "Responder";
  } else {
    avisoResposta.hidden = true;
    tweet.placeholder = "O que está acontecendo?";
    document.getElementById("texto-btn-postar").textContent = "Publicar";
  }

  document.getElementById("modal").classList.add("aberto");
  tweet.focus();
}

window.fecharModal = function () {
  document.getElementById("modal").classList.remove("aberto");
  respondendoA = null;
};

window.fecharModalFora = function (e) {
  if (e.target !== e.currentTarget) return;
  if (e.currentTarget.id === "modal") window.fecharModal();
  else fecharModalPerfil();
};

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  window.fecharModal();
  fecharModalPerfil();
});

window.atualizarContador = function () {
  const len = document.getElementById("tweet").value.length;
  const contador = document.getElementById("contador");
  contador.textContent = `${len} / ${LIMITE_TWEET}`;
  contador.className = "char-count" +
    (len >= LIMITE_TWEET ? " limite" : len >= LIMITE_TWEET - 14 ? " perto" : "");
};

window.postar = async function () {
  const texto = document.getElementById("tweet").value.trim();

  if (!texto) {
    alert("Escreva algo antes de postar!");
    return;
  }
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

  // Desativa o botão enquanto envia, para não publicar duas vezes
  const botao = document.querySelector(".btn-postar");
  botao.disabled = true;

  try {
    await addDoc(collection(db, "posts"), novo);
    document.getElementById("tweet").value = "";
    window.atualizarContador();
    window.fecharModal();
  } catch (e) {
    console.error("Erro ao publicar:", e);
    alert("Não foi possível publicar: " + e.message);
  } finally {
    botao.disabled = false;
  }
};

// ══════════════════ TOPO E PERFIL DO USUÁRIO LOGADO ══════════════════
function atualizarTopo() {
  const perfil = meuPerfil();
  const link = document.getElementById("link-meu-perfil");
  link.href = "#/perfil/" + encodeURIComponent(meuUid);
  link.replaceChildren(criarAvatar(perfil?.foto, 34));

  document.getElementById("usuario-logado").textContent = perfil
    ? (perfil.nome ? `${perfil.nome} @${perfil.username}` : "@" + perfil.username)
    : "";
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
  modal.classList.add("aberto");
  document.getElementById("edit-nome").focus();
}

function fecharModalPerfil() {
  const modal = document.getElementById("modal-perfil");
  modal.classList.remove("aberto");
  modal.dataset.completar = "";
}
window.fecharModalPerfil = fecharModalPerfil;

function mostrarPreviewFoto(foto) {
  document.getElementById("preview-foto").replaceChildren(criarAvatar(foto, 80));
  document.getElementById("btn-remover-foto").hidden = !foto;
}

window.escolherFoto = async function (e) {
  const arquivo = e.target.files[0];
  e.target.value = "";
  if (!arquivo) return;
  if (!arquivo.type.startsWith("image/")) {
    alert("Escolha um arquivo de imagem.");
    return;
  }
  try {
    fotoEditada = await reduzirFoto(arquivo);
    mostrarPreviewFoto(fotoEditada);
  } catch (erro) {
    console.error("Erro ao abrir a foto:", erro);
    alert("Não foi possível usar essa imagem. Tente uma foto JPG ou PNG.");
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
  const imagem = await createImageBitmap(arquivo);
  const lado = Math.min(imagem.width, imagem.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const contexto = canvas.getContext("2d");
  contexto.fillStyle = "#ffffff"; // fundo para imagens com transparência
  contexto.fillRect(0, 0, 256, 256);
  contexto.drawImage(imagem, (imagem.width - lado) / 2, (imagem.height - lado) / 2, lado, lado, 0, 0, 256, 256);
  imagem.close?.();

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
