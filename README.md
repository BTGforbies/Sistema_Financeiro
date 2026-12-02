# Financeiro Tigas

Painel financeiro público com timeline, entradas, saídas, recorrências e registros anônimos de acesso. Qualquer visitante pode ler os dados financeiros e logs. Criar ou excluir lançamentos exige uma chave de administração.

## Rodar localmente

Requer Node.js 18 ou superior. Não há dependências para instalar.

```powershell
$env:ADMIN_TOKEN = 'uma-chave-longa-aleatoria-com-pelo-menos-20-caracteres'
npm start
```

Abra `http://localhost:3000`. Use **Acesso administrador** para informar a chave e cadastrar suas entradas e saídas. Para trocar a porta, defina `PORT`.

Os dados ficam em `data/finance.json`, criado automaticamente. Essa pasta e o arquivo `.env` estão fora do Git. Faça backup da pasta `data` antes de mover o serviço. Em produção, use HTTPS, configure `ADMIN_TOKEN` como variável secreta no provedor e use armazenamento persistente para a pasta `data`.

## GitHub Pages

A página pública pode ser publicada a partir da raiz da branch `main`. No Pages, o painel lê `public-data.json`, que começa vazio. Para divulgar lançamentos, atualize esse arquivo no repositório e faça um commit. O Pages não executa a API Node, não permite adicionar lançamentos pelo painel e não registra os acessos de visitantes; essas limitações aparecem na interface.

Para usar edição pelo painel e registros anônimos de acesso, hospede a aplicação em um serviço compatível com Node e disco persistente. O comando de inicialização é `npm start`.

## Privacidade e acesso

No servidor Node, entradas, saídas, valores, títulos, categorias, observações, histórico de criação e exclusão, horários de acesso e contagem de visitas são públicos pela API `/api/state`. No GitHub Pages, os dados presentes em `public-data.json` são públicos. Não cadastre dados que não queira divulgar. A aplicação Node não armazena IP ou identificador do visitante. A chave de edição fica apenas na variável de ambiente do servidor e na sessão do navegador do administrador.

O arquivo antigo `meu-mes.html` permanece apenas na cópia local e não entra no repositório. Seus dados anteriores estavam no `localStorage` daquele navegador e não são enviados automaticamente para a nova API; recadastre o que desejar tornar público.
