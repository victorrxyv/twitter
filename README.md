# Shaolean Hub

Página no estilo do Twitter, com Firebase (Auth + Firestore), publicada no GitHub Pages.

Dá para postar, responder, retuitar, curtir, seguir pessoas, ver perfis e editar o próprio perfil com foto.

## Regras do Firestore

As regras de segurança ficam em `firestore.rules`. Sempre que esse arquivo mudar, publique de novo:
Firebase Console → Firestore Database → Regras → cole o conteúdo → **Publicar**.

## Testar localmente (sem mexer no banco de verdade)

Precisa do Node e do Java 25 ou mais novo.

```
npx firebase-tools emulators:start --project twitter-d8ba9
```

Depois abra http://localhost:15000. Nessa porta o site usa o Auth e o Firestore locais.
