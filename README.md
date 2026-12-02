# Financeiro Tigas

Painel financeiro público com timeline, entradas, saídas, recorrências e registros anônimos de acesso. Qualquer visitante pode ler os dados financeiros e logs. Criar, editar ou excluir lançamentos exige apenas uma senha compartilhada; não há vínculo com e-mail.

## Rodar localmente

Requer Node.js 18 ou superior. Não há dependências para instalar.

```powershell
$env:ADMIN_PASSWORD = 'sua-senha-de-edicao'
npm start
```

Abra `http://localhost:3000`. Use **Entrar com senha** para cadastrar, editar e excluir entradas e saídas. Para trocar a porta, defina `PORT`. O arquivo `.env` local também pode definir `ADMIN_PASSWORD` sem entrar no Git.

Os dados ficam em `data/finance.json`, criado automaticamente. Essa pasta e o arquivo `.env` estão fora do Git. Faça backup da pasta `data` antes de mover o serviço. Em produção, use HTTPS, configure `ADMIN_PASSWORD` como variável secreta no provedor e use armazenamento persistente para a pasta `data`.

## GitHub Pages

A página pública é publicada a partir da raiz da branch `main`. Enquanto `config.json` tiver `apiBase` vazio, o painel lê `public-data.json` e funciona somente para consulta. Para divulgar lançamentos nesse modo, atualize o JSON e faça um commit. O GitHub Pages sozinho não executa a API Node nem registra os acessos de visitantes.

Para usar a senha compartilhada no Pages, hospede a API em um serviço compatível com Node e disco persistente. Configure `ADMIN_PASSWORD` no serviço e coloque a URL HTTPS da API em `config.json`, por exemplo `"apiBase": "https://seu-servidor.example"`. O servidor permite chamadas do Pages pelo domínio configurado em `PUBLIC_ORIGIN` (padrão: `https://btgforbies.github.io`). O comando de inicialização é `npm start`. Nunca coloque a senha em `config.json` ou em arquivos publicados.

## Privacidade e acesso

No servidor Node, entradas, saídas, valores, títulos, categorias, observações, histórico de criação e exclusão, horários de acesso e contagem de visitas são públicos pela API `/api/state`. No modo de consulta do GitHub Pages, os dados presentes em `public-data.json` são públicos. Não cadastre dados que não queira divulgar. A aplicação Node não persiste IP ou identificador do visitante no histórico; usa o endereço de rede temporariamente para limitar tentativas de senha. A senha fica apenas na configuração privada do servidor. Após o login, o navegador guarda uma sessão temporária de até 12 horas. Quem souber a senha pode alterar e excluir todos os lançamentos.

O arquivo antigo `meu-mes.html` permanece apenas na cópia local e não entra no repositório. Seus dados anteriores estavam no `localStorage` daquele navegador e não são enviados automaticamente para a nova API; recadastre o que desejar tornar público.
