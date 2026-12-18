import { initializeApp } from "https://www.gstatic.com/firebasejs/12.12.0/firebase-app.js";
import {
  getAuth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} 
from "https://www.gstatic.com/firebasejs/12.12.0/firebase-auth.js";
import {
  getFirestore,
  collection,
  addDoc,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp,
  doc,
  setDoc,
  getDoc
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
const auth = getAuth();
const db = getFirestore();

// username do usuário logado (carregado do Firestore)
let usernameAtual = "";
let nomeAtual = "";

// ── cadastro ou login ──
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

// ── Busca username do usuário no Firestore ──
async function carregarUsername(uid) {
  try {
    const snap = await getDoc(doc(db, "usuarios", uid));
    if (snap.exists()) {
      usernameAtual = snap.data().username;
      nomeAtual = snap.data().nome;
    } else {
      usernameAtual = "";
      nomeAtual = "";
    }
  } catch (e) {
    console.error("Erro ao carregar o perfil:", e);
    usernameAtual = "";
    nomeAtual = "";
  }
  document.getElementById("usuario-logado").textContent =
  nomeAtual
    ? `${nomeAtual} @${usernameAtual}` 
    : "@" + usernameAtual;
}

// ── Controle de páginas ──
function mostrarFeed(user) {
  document.getElementById("pagina-login").style.display = "none";
  document.getElementById("pagina-feed").style.display = "block";
  document.getElementById("fab").style.display = "flex";
  carregarUsername(user.uid);
}

function mostrarLogin() {
  document.getElementById("pagina-login").style.display = "flex";
  document.getElementById("pagina-feed").style.display = "none";
  document.getElementById("fab").style.display = "none";
}

// ── Observa estado de autenticação ──
onAuthStateChanged(auth, (user) => {
  if (user) {
    mostrarFeed(user);
    carregarFeed();
  } else {
    // Encerra o listener ao sair; senão, no próximo login o feed não recarrega
    pararFeed();
    mostrarLogin();
  }
});

// ── Login / Cadastro ──
window.login = async function () {
  const email = document.getElementById("email").value.trim();
  const senha = document.getElementById("senha").value;

  if (!email || !senha) {
    alert("Preencha email e senha!");
    return;
  }

  if (modoAtual === "login") {
    // ── Modo login: só email e senha ──
    try {
      await signInWithEmailAndPassword(auth, email, senha);
    } catch (e) {
      alert("Erro: " + e.message);
    }

  } else {
    // ── Modo cadastro: precisa de nome e username ──
    const nome     = document.getElementById("nome").value.trim();
    const username = document.getElementById("username").value.trim();

    if (!username) {
      alert("Preencha o @username para criar uma conta!");
      return;
    }
    try {
      const cred = await createUserWithEmailAndPassword(auth, email, senha);
      await setDoc(doc(db, "usuarios", cred.user.uid), {
        nome:     nome,
        username: username,
        email:    email
      });
      // O feed abre assim que a conta é criada, antes de o perfil ser salvo;
      // recarrega para o nome e o @ aparecerem sem precisar dar F5
      await carregarUsername(cred.user.uid);
    } catch (e) {
      alert("Erro: " + e.message);
    }
  }
};

// ── Logout ──
window.logout = async function () {
  try {
    await signOut(auth);
  } catch (e) {
    alert("Erro ao sair: " + e.message);
  }
};

// ── Modal ──
window.abrirModal = function () {
  document.getElementById("modal").classList.add("aberto");
  document.getElementById("tweet").focus();
};

window.fecharModal = function () {
  document.getElementById("modal").classList.remove("aberto");
};

window.fecharModalFora = function (e) {
  if (e.target === document.getElementById("modal")) {
    window.fecharModal();
  }
};

window.atualizarContador = function () {
  const len = document.getElementById("tweet").value.length;
  const el = document.getElementById("contador");
  el.textContent = `${len} / 144`;
  el.className = "char-count" +
    (len >= 144 ? " limite" : len >= 130 ? " perto" : "");
};

// ── Postar ──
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

  // Desativa o botão enquanto envia, para não publicar duas vezes
  const botao = document.querySelector(".btn-postar");
  botao.disabled = true;

  try {
    await addDoc(collection(db, "posts"), {
      texto,
      user: usernameAtual || auth.currentUser.email,
      nome: nomeAtual,
      data: serverTimestamp()
    });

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

// ── Feed em tempo real ──
// Guarda a função que encerra o listener do feed (null = feed parado)
let cancelarFeed = null;

function pararFeed() {
  if (cancelarFeed) {
    cancelarFeed();
    cancelarFeed = null;
  }
}

function mostrarAvisoNoFeed(classeIcone, texto) {
  const li = document.createElement("li");
  li.className = "feed-vazio";

  const icone = document.createElement("i");
  icone.className = classeIcone;
  icone.setAttribute("aria-hidden", "true");

  li.append(icone, " " + texto);
  document.getElementById("feed").replaceChildren(li);
}

// Monta o <li> de um post usando textContent/append com texto:
// o que o usuário digitou nunca vira HTML, então ninguém consegue
// injetar <script>, <img onerror=...> etc. no feed dos outros.
function criarItemPost(p) {
  const li = document.createElement("li");
  const article = document.createElement("article");

  const autor = document.createElement("p");
  autor.className = "post-user";
  const icone = document.createElement("i");
  icone.className = "fa-solid fa-user-circle";
  autor.append(icone, " ");
  if (p.nome) autor.append(p.nome + " ");
  const username = document.createElement("span");
  username.className = "post-username";
  username.textContent = "@" + (p.user ?? "");
  autor.append(username);

  const texto = document.createElement("p");
  texto.className = "post-texto";
  texto.textContent = p.texto ?? "";

  article.append(autor, texto);

  if (p.data?.toDate) {
    const data = p.data.toDate();
    const time = document.createElement("time");
    time.className = "post-data";
    time.dateTime = data.toISOString();
    time.textContent = data.toLocaleString("pt-BR");
    article.append(time);
  }

  li.append(article);
  return li;
}

function carregarFeed() {
  if (cancelarFeed) return;

  const q = query(collection(db, "posts"), orderBy("data", "desc"));

  cancelarFeed = onSnapshot(q, (snapshot) => {
    if (snapshot.empty) {
      mostrarAvisoNoFeed("fa-regular fa-face-frown", "Nenhum post ainda. Seja o primeiro!");
      return;
    }

    document.getElementById("feed")
      .replaceChildren(...snapshot.docs.map(d => criarItemPost(d.data())));
  }, (erro) => {
    // Ex.: regras do Firestore negando acesso. O listener morre aqui,
    // então libera para tentar de novo no próximo login.
    console.error("Erro ao carregar o feed:", erro);
    cancelarFeed = null;
    mostrarAvisoNoFeed("fa-solid fa-triangle-exclamation", "Não foi possível carregar os posts. Tente de novo mais tarde.");
  });
}
