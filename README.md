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

## Publicação

Este projeto precisa de um servidor Node ativo para compartilhar dados entre visitantes. Publicar somente os arquivos no GitHub Pages não executa a API nem guarda lançamentos. Hospede a aplicação em um serviço compatível com Node e disco persistente; o comando de inicialização é `npm start`.

## Privacidade e acesso

Entradas, saídas, valores, títulos, categorias, observações, histórico de criação e exclusão, horários de acesso e contagem de visitas são públicos pela API `/api/state`. Não cadastre dados que não queira divulgar. O sistema não armazena IP ou identificador do visitante. A chave de edição fica apenas na variável de ambiente do servidor e na sessão do navegador do administrador.

O arquivo antigo `meu-mes.html` permanece apenas na cópia local e não entra no repositório. Seus dados anteriores estavam no `localStorage` daquele navegador e não são enviados automaticamente para a nova API; recadastre o que desejar tornar público.
