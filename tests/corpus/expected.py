# topic=None: o assunto não está no dicionário da 1ª etapa, então o certo é ficar PENDENTE.
# Resultado esperado, escrito a partir das FONTES (src/), sem consultar o motor. Rode: python3 tests/corpus/expected.py
import json,os
D=os.path.dirname(os.path.abspath(__file__))
def q(n,st,ops=(),key=None,topic=None,expl=None,kind=None,ans=None,**k):
    return dict(number=str(n),kind=kind or ('objective' if ops else 'discursive'),statement=st,options=list(ops),key=key,topic=topic,**({'explanation':expl} if expl else {}),**({'answer':ans} if ans else {}),**k)
def w(f,**k):
    base=dict(file=f,review='conferido na fonte pelo desenvolvimento; falta conferência de uma pessoa da disciplina',headings=[],paragraphs=[],tables=[],formulas=[],questions=[],duplicates=[]); base.update(k)
    json.dump(base,open(f'{D}/{f}.expected.json','w'),ensure_ascii=False,indent=1)
CE=['Certo','Errado']
w('multipla.pdf',headings=['Simulado geral','Gabarito'],questions=[
 q(1,'Uma loja aumentou o preço de uma camisa de R$ 80,00 em 15%. Depois do aumento, um cliente obteve um desconto de 10% no caixa. Quanto ele pagou pela camisa?',['R$ 82,80','R$ 84,00','R$ 86,40','R$ 88,00','R$ 92,00'],'A','porcentagem'),
 q(2,'Em uma cadeia alimentar de um lago, as algas são produtoras, pequenos crustáceos se alimentam delas e os peixes se alimentam dos crustáceos. Nessa cadeia alimentar, os crustáceos ocupam o nível de',['produtores.','consumidores primários.','consumidores secundários.','decompositores.','predadores de topo.'],'B','cadeias-e-teias-alimentares'),
 q(3,'Um capital de R$ 2.000,00 foi aplicado a juros simples, a uma taxa de 1,5% ao mês. Qual é o montante ao final de 8 meses?',['R$ 2.120,00','R$ 2.180,00','R$ 2.240,00','R$ 2.300,00','R$ 2.420,00'],'C','juros-simples-e-compostos'),
 q(4,'Um dado comum é lançado duas vezes. Qual é a probabilidade de que a soma dos resultados seja igual a 7?',['1/12','1/9','1/6','5/36','1/4'],'C','probabilidade'),
 q(5,'Um veículo parte do repouso e atinge 72 km/h em 10 segundos, em linha reta. Qual foi a aceleração média do veículo nesse trecho?',['1 m/s²','2 m/s²','5 m/s²','7,2 m/s²','10 m/s²'],'B','velocidade-e-aceleracao'),
 q(6,'De quantas maneiras diferentes cinco pessoas podem sentar em uma fila de cinco cadeiras?',['5','25','60','120','3125'],'D','contagem'),
 q(7,'As notas de um estudante em cinco provas foram 6, 7, 7, 8 e 9. Calcule a mediana e a moda dessas notas.',['mediana 7 e moda 7','mediana 7,4 e moda 7','mediana 8 e moda 9','mediana 7 e moda 8','mediana 6 e moda 7'],'A','media-mediana-e-moda'),
 q(8,'A mata atlântica já cobriu grande parte do litoral brasileiro. A principal causa histórica de sua redução foi',['a queda natural da fertilidade do solo.','a ocupação urbana e a exploração agrícola.','o avanço do mar sobre a costa.','a ausência de chuvas na região.','a competição com espécies do cerrado.'],'B','biomas',alsoOk=['dominios-brasileiros','problemas-ambientais'])])
w('formulas.pdf',headings=['Exercícios de álgebra','Fórmulas de apoio'],paragraphs=['A solução geral da equação do segundo grau usa o discriminante.','A área do círculo de raio r é dada pela expressão abaixo.'],formulas=['Δ = b² − 4ac','A = πr²'],questions=[
 q(1,'Quais são as raízes da equação x² − 5x + 6 = 0?',['1 e 6','2 e 3','−2 e −3','−1 e 6'],'B','funcoes-do-2-grau'),
 q(2,'O valor de √144 + 2³ é',['18','20','24','152'],'B','operacoes-e-fracoes'),
 q(3,'Resolva a expressão 3/4 + 1/2 e assinale o resultado.',['4/6','5/4','3/8','1/2'],'B','operacoes-e-fracoes'),
 q(4,'Na reação 2 H₂ + O₂ → 2 H₂O, quantos mols de água são formados a partir de 4 mols de gás hidrogênio?',['1','2','4','8'],'C','estequiometria')])
w('discursivas.pdf',headings=['Questões discursivas'],questions=[
 q(1,'Explique, em até dez linhas, por que o tráfico de pessoas escravizadas foi central para a economia colonial brasileira.',topic='escravidao-e-resistencia',alsoOk=['economia-colonial'],ans='O tráfico fornecia mão de obra para a lavoura de exportação e era, ele próprio, um negócio lucrativo.'),
 q(2,'Um trem percorre 180 km em 2 horas e 30 minutos.\na) Calcule a velocidade média em km/h.\nb) Converta esse valor para m/s.',topic='velocidade-e-aceleracao'),
 q(3,'Compare a fotossíntese e a respiração celular quanto aos reagentes, aos produtos e ao lugar da célula em que ocorrem.',topic=None)])
w('teoria.pdf',headings=['Ecologia','Cadeias alimentares','Níveis tróficos','Pirâmides ecológicas','Referências'],paragraphs=[
 'Uma cadeia alimentar é definida como a sequência de seres vivos em que cada um serve de alimento para o seguinte. O fluxo de energia segue um único sentido, dos produtores para os consumidores.',
 'Exemplo: o capim é comido pelo gafanhoto, que é comido pelo sapo, que é comido pela cobra.','Observação: os decompositores atuam em todos os níveis e devolvem os nutrientes ao ambiente.',
 'Cada posição na cadeia recebe o nome de nível trófico. Os produtores ocupam o primeiro nível, e os consumidores primários ocupam o segundo nível.','Produtores: plantas e algas.','Consumidores: animais que se alimentam de outros seres.','Decompositores: fungos e bactérias.',
 'A pirâmide de energia mostra quanto da energia passa de um nível para o outro. Apenas cerca de dez por cento da energia é transferida, e o restante se perde na forma de calor.','SOUZA, Maria. Ecologia para o ensino médio. Manaus: Editora Modelo, 2018.'],
 sections=[dict(title='Cadeias alimentares',topic='cadeias-e-teias-alimentares')])
w('vf.docx',headings=['Certo ou errado'],paragraphs=['Julgue os itens a seguir.'],questions=[
 q(1,'A respiração celular ocorre apenas em células animais.',CE,'E',None,kind='judgment'),
 q(2,'Em um triângulo retângulo, o quadrado da hipotenusa é igual à soma dos quadrados dos catetos.',CE,'C',None,kind='judgment'),
 q(3,'O clima é o estado momentâneo da atmosfera em um lugar.',CE,None,'clima',kind='judgment')])
T=[['Mês','Livros'],['Março','120'],['Abril','150'],['Maio','90']]
w('tabelas.docx',headings=['Tratamento da informação'],tables=[T],questions=[
 q(1,'A tabela mostra a quantidade de livros emprestados por uma biblioteca em três meses.\nMês | Livros\nMarço | 120\nAbril | 150\nMaio | 90\nDe acordo com a tabela, qual foi a média mensal de empréstimos?',['100','110','120','150'],'C','media-mediana-e-moda',expl='a soma dos três meses é 360, e 360 dividido por 3 é 120.',alsoOk=['graficos-e-tabelas']),
 q(2,'Usando os dados da mesma tabela, em qual mês houve menos empréstimos?',['Março','Abril','Maio','Nenhum'],'C','graficos-e-tabelas')])
w('conteudos.docx',headings=['Conteúdo programático','Matemática','Biologia'],paragraphs=['Porcentagem e juros','Funções do primeiro e do segundo grau','Geometria plana','Citologia','Genética mendeliana','Ecologia'])
w('misturado.pdf',headings=['Avaliação interdisciplinar','Respostas'],questions=[
 q(1,'Durante o período colonial, a economia açucareira do Nordeste se organizou em torno de grandes propriedades. Que nome recebiam essas propriedades, com casa-grande, senzala e moenda?',['Quilombos','Engenhos','Feitorias','Aldeamentos'],'B','economia-colonial'),
 q(2,'Um mapa está na escala de 1:50.000. Nesse mapa, a distância entre duas cidades é de 8 cm. Qual é a distância real entre elas?',['400 m','4 km','40 km','400 km'],'B','escala-e-leitura-de-mapas'),
 q(3,'A solução aquosa de uma substância apresentou pH igual a 2. Essa solução é',['neutra.','básica.','ácida.','saturada.'],'C',None),
 q(4,'Uma onda sonora tem frequência de 170 Hz e se propaga no ar a 340 m/s. Qual é o comprimento de onda?',['0,5 m','2 m','170 m','510 m'],'B',None),
 q(5,'Sobre a organização do trabalho em grupo, assinale a alternativa que descreve melhor o papel do coordenador.',['Decidir tudo sozinho.','Distribuir tarefas e acompanhar prazos.','Fazer as tarefas de todos.','Avaliar apenas o resultado final.'],'B',None)])
w('sem-gabarito.txt',headings=['LISTA DE REVISÃO - PROFESSORA ANA'],questions=[
 q(1,'Assinale a alternativa em que todas as palavras são oxítonas.',['café, sofá, você','mesa, lápis, caderno','árvore, médico, rápido','amor, livro, porta']),
 q(2,'Qual das figuras de linguagem aparece em "A cidade acordou cansada"?',['metonímia','personificação','hipérbole','eufemismo'],None,'figuras-de-linguagem'),
 q(3,'O relevo brasileiro é formado principalmente por planaltos, planícies e depressões. Observe o mapa e indique a região em que predominam as planícies.',['Serra da Mantiqueira','Pantanal','Chapada Diamantina','Serra do Mar'],None,'relevo-e-solos')])
w('irregular.txt',headings=['EXERCICIOS DE FISICA turma 2B'],questions=[
 q(1,'Um corpo de massa 5 kg sofre a ação de uma força resultante de 20 N. Qual a aceleração?',['2 m/s²','4 m/s²','5 m/s²','100 m/s²'],'B','leis-de-newton'),
 q(2,'A unidade de potencia elétrica no SI é o',['joule','watt','volt','ohm'],'B','trabalho-e-potencia',alsoOk=['conservacao-da-energia','fontes-de-energia']),
 q(3,'Um chuveiro de 5500 W fica ligado por 2 horas. Qual foi o consumo de energia, em kWh?',['2,75','5,5','11','5500'],'C','trabalho-e-potencia',alsoOk=['conservacao-da-energia','fontes-de-energia'])])
C='Um capital de R$ 500 foi aplicado a juros simples'
w('repetidas.md',headings=['Banco de questões'],questions=[
 q(1,C+' de 3% ao mês. Qual é o montante ao final de 4 meses?',['R$ 515','R$ 545','R$ 560','R$ 600'],'C','juros-simples-e-compostos'),
 q(2,'Qual é a organela responsável pela respiração celular nas células eucarióticas?',['Ribossomo','Mitocôndria','Lisossomo','Complexo golgiense'],'B',None),
 q(3,C+', de 3% ao mês. Qual é o montante ao final de 4 meses?',['R$ 600','R$ 560','R$ 545','R$ 515'],'B','juros-simples-e-compostos'),
 q(4,'Um capital de R$ 900 foi aplicado a juros simples de 2% ao mês. Qual é o montante ao final de 6 meses?',['R$ 918','R$ 1.008','R$ 1.080','R$ 1.800'],'B','juros-simples-e-compostos'),
 q(5,'Qual é a capital do estado do Amazonas?',['Belém','Manaus','Rio Branco','Porto Velho'],'B',None)],
 duplicates=[dict(a='1',b='3',match='equivalent')])
w('figuras.pdf',headings=['Geometria'],questions=[
 q(1,'Observe a figura, que representa um terreno retangular.\nSabendo que os lados medem 20 m e 8 m, qual é a área do terreno?',['28 m²','56 m²','160 m²','320 m²'],'C',None,image=True),
 q(2,'Um triângulo retângulo tem catetos de 6 cm e 8 cm. Quanto mede a hipotenusa?',['7 cm','10 cm','14 cm','48 cm'],'B',None)])
w('integral.pdf',headings=['Porcentagem no dia a dia','Exercícios','Gabarito'],paragraphs=['Porcentagem é uma forma de comparar uma parte com o total, tomando o total como 100. Um desconto de 25% significa que, a cada R$ 100, o cliente deixa de pagar R$ 25.','Exemplo: um aumento de 10% sobre R$ 50 acrescenta R$ 5, e o novo preço é R$ 55.'],questions=[
 q(1,'Uma mochila de R$ 120 foi vendida com desconto de 25%. Quantos por cento do preço original o cliente pagou?',['25%','50%','75%','95%'],'C','porcentagem'),
 q(2,'Uma mochila de R$ 120 foi vendida, com desconto de 25%. Quantos por cento do preço original o cliente pagou?',['95%','75%','50%','25%'],'B','porcentagem'),
 q(3,'Em um campeonato, cada equipe joga uma vez contra todas as outras. Com 6 equipes, quantos jogos são realizados ao todo?',['6','12','15','30'],'C','contagem'),
 q(4,'O salário de Ana sofreu um aumento de 8% e passou a ser de R$ 2.160. Qual era o salário antes do aumento?',['R$ 1.900','R$ 2.000','R$ 2.080','R$ 2.152'],None,'porcentagem')],
 sections=[dict(title='Porcentagem no dia a dia',topic='porcentagem')],duplicates=[dict(a='1',b='2',match='equivalent')])
