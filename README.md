# Financeiro Tigas

[Abrir o painel](https://btgforbies.github.io/Sistema_Financeiro/)

Entradas, saídas, recorrências, saldo mensal, investimentos guardados e registros públicos de acesso. A edição usa uma senha compartilhada e não depende de e-mail. A senha é validada no servidor; os arquivos públicos não contêm seu valor.

## Dados

O painel no GitHub Pages usa a API indicada em `config.json`. A API em `api/worker.js` grava os lançamentos e o histórico em um banco D1 persistente, que permanece separado das publicações de código. Cada alteração e seu registro são salvos na mesma transação. Edições com uma versão antiga do lançamento são recusadas para evitar sobrescrever mudanças de outro acesso. Exclusões podem ser restauradas em **Atividades** por quem entrar com a senha.

Os valores e logs são públicos. Os acessos não têm vínculo com e-mail e não guardam IP no histórico. As sessões de edição duram até 12 horas; as tentativas incorretas de senha têm limite.

Os investimentos ficam em um registro separado dos lançamentos mensais. O cartão mostra o valor guardado somado ao saldo do mês e uma projeção opcional com aporte mensal, taxa mensal informada pelo usuário e prazo. A taxa começa em zero. A projeção considera aportes no fim de cada mês e não desconta impostos ou taxas.

## Desenvolvimento local

Use Node.js 24.15 ou superior compatível com as dependências do projeto.

```powershell
npm ci
npm test
npm start
```

Configure `ADMIN_PASSWORD` no ambiente ou no arquivo local `.env`, que está fora do Git. Abra `http://localhost:3000`. O servidor local utiliza a mesma API e grava em `data/finance.sqlite`; a pasta `data` também está fora do Git. Se houver `data/finance.json` da versão anterior, os registros são copiados para o banco na primeira inicialização e o arquivo original é preservado.

Os testes cobrem autenticação, formulários, leitura em dois navegadores simulados, persistência após reinicialização, edições simultâneas, restauração, recorrências e totais em centavos.

## Publicação

O GitHub Pages publica a raiz da branch `main`. A API possui sua configuração de hospedagem em `api/.openai/hosting.json`, com o banco `DB`. Configure `ADMIN_PASSWORD` como segredo e `PUBLIC_ORIGIN` como a origem do Pages na hospedagem da API. O comando `node scripts/build.mjs`, executado em `api`, gera o Worker para publicação.

O arquivo local original `meu-mes.html` e os arquivos de dados anteriores são preservados. O painel publicado utiliza o banco compartilhado; os arquivos antigos não substituem esse banco a cada deploy.
