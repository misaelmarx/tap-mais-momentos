# Tap+ Momentos

Sistema de fotos para eventos, em português. O organizador cria cada evento e distribui o QR Code. Os convidados enviam fotos pelo celular. O operador controla a fila e abre o telão em outra janela.

## Demonstração neste computador

Requisitos: Node.js 24 e npm. No Windows, abra Demonstracao-Windows.cmd para instalar as dependências na primeira execução e iniciar a demonstração.

```sh
npm ci
npm run demo
```

Abra http://127.0.0.1:3000 e clique em **Abrir demonstração**. Há três eventos fictícios. A demonstração aceita conexões apenas deste computador e grava em `.tap-data/demo`.

## Operação

1. Crie um evento. Entregue o link do painel e a senha gerada à equipe.
2. Abra **QR Code** no painel e baixe o PNG. O QR Code usa a URL pública configurada.
3. No notebook do LED, use o modo de vídeo **Estender**. Abra **Abrir telão**, arraste a janela para a segunda tela e clique em **Tela cheia**.
4. Em **Configurações**, defina **Automático** ou **Com aprovação**, duração, fundo e disponibilidade dos envios. Uma mudança de modo vale para os próximos envios.
5. Para interromper uma foto, use **Retirar do telão** na seção **Agora no telão** ou na lista. Em **Retiradas**, é possível restaurar.
6. O administrador pode baixar um ZIP com todas as fotos processadas do evento, incluindo as que ficaram fora da exibição.

## Hospedagem

1. Copie `.env.example` para `.env.local`. Defina `TAP_ADMIN_PASSWORD` com uma senha forte de pelo menos 12 caracteres. Configure `TAP_PUBLIC_URL` com sua URL HTTPS e `TAP_DATA_DIR` em um volume persistente. Use um diretório diferente do banco da demonstração e deixe `TAP_DEMO` desativado.
2. Execute `npm ci`, `npm run build` e `npm start`. Use uma única instância do aplicativo Node.js atrás do HTTPS. Configure o proxy para aceitar requisições de até 12 MB e preservar a origem pública. Restrinja o volume de dados ao processo do app e mantenha backups consistentes do SQLite.
3. Antes do primeiro evento, abra o QR Code com um celular fora da rede local e ensaie no LED. Verifique a câmera nativa e o formato de foto no iPhone e no Android que a equipe vai usar.

Esta edição usa Next.js, SQLite com fotos privadas no banco e sincronização por consultas a cada 1,7 s no telão. Eventos simultâneos usam filas e credenciais independentes. O telão segue reproduzindo as últimas fotos carregadas enquanto a janela permanece aberta, retoma a lista do servidor ao reconectar e pode reutilizar até 28 imagens em memória. Usa a área de vídeo da janela e preserva a proporção de cada foto. Controladoras que exibem somente parte da saída precisam ser configuradas no sistema de vídeo.

Limites iniciais por evento: 2.000 fotos, 12 MB por envio, processamento JPEG de até 2.160 px no maior lado. A decodificação HEIF/HEIC depende do formato interno e da biblioteca da hospedagem. Os originais e os metadados das fotos não são armazenados. O banco e as imagens desta edição precisam de um volume persistente em uma única instância. Para distribuir carga entre servidores, será necessário migrar a persistência para banco e armazenamento compartilhados.

## Verificações do projeto

```sh
npm run lint
npm test
npm run build
```

As fotos dos eventos de exemplo foram geradas para a demonstração. O logotipo usa a imagem enviada pela Tap+.



A validação no Chrome com Playwright usou as dimensões de 1536 × 1024, 820 × 1180 e 390 × 844. O axe não apontou violações WCAG 2.0/2.1 A e AA nas telas auditadas. Em uma execução local da versão de produção, a página de exemplo do convidado transferiu cerca de 341 KiB e teve LCP de 308 ms. Esses valores são da rede local de teste.

Foram verificados dois eventos simultâneos, credenciais isoladas, envio automático, aprovação, retirada e restauração, QR Code, tela cheia, enquadramento vertical, fundo desfocado, queda e retorno da rede e download do acervo. A câmera nativa precisa de ensaio em aparelho físico.

A direção visual foi criada com a ferramenta integrada ImageGen. As capturas do aplicativo foram comparadas com a proposta em hierarquia, cores, tipografia, navegação, composição e controles. As fotos e datas na demonstração são exemplos. Os modos usam os nomes finais “Automático” e “Com aprovação”. A tela do convidado acrescenta um aviso de exibição, e a do operador inclui as ações de configuração e download.

### Exibição, participação e consumo

- Em **Configurações**, escolha o mosaico, a posição e o tamanho do QR Code durante o loop, os desafios dos convidados e o intervalo dos anúncios.
- Use **Moldura** para aplicar uma arte transparente e **Publicidade** para inserir anúncios estáticos. Use **Destacar** em um envio liberado e **Voltar ao loop** para retomar a programação.
- O boomerang grava por 3 segundos no site, sem áudio (requer HTTPS ou localhost e permissão de câmera). Para vídeos da galeria, usa até os primeiros 3 segundos. O navegador do convidado gera uma sequência de quadros compactada em até 1 MB. O telão reproduz esses quadros de ida e volta. No ZIP, os boomerangs incluem uma imagem de capa e a sequência de quadros com suas dimensões.
- O administrador pode definir a senha do operador ao criar o evento ou alterá-la em **Acesso do operador**. A alteração encerra as sessões daquele operador.
- **Consumo da VPS**, no painel principal, mostra CPU e RAM do processo Tap+ Momentos, uso da máquina, espaço no volume de dados e armazenamento por evento. O total do aplicativo inclui a instalação e o banco SQLite com seus arquivos auxiliares.
- Na atualização, o aplicativo adiciona os novos campos ao SQLite na primeira execução e conserva os eventos e envios existentes. Use o procedimento habitual de backup da VPS antes de atualizar.
