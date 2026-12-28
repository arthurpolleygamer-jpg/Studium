import json,os,sys; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__))); import expected as X
X.D=os.path.dirname(os.path.abspath(__file__)); q,w=X.q,X.w
w('apostila.pdf',headings=['Física: dinâmica e energia','As leis de Newton','Força de atrito','Exercícios','Gabarito'],formulas=['F = ma'],tables=[[['Superfícies','Estático','Cinético'],['Borracha e asfalto','0,85','0,65'],['Aço e gelo','0,03','0,02'],['Madeira e madeira','0,40','0,20']]],
 paragraphs=['A primeira lei de Newton afirma que um corpo permanece em repouso ou em movimento retilíneo uniforme se a força resultante sobre ele for nula.','A segunda lei relaciona a força resultante, a massa e a aceleração:','O atrito é a força que se opõe ao deslizamento entre superfícies em contato. Ele depende da força normal e do coeficiente de atrito.'],
 questions=[q(1,'Um bloco de 4 kg é puxado por uma força resultante de 12 N. Determine a aceleração do bloco.',['2 m/s²','3 m/s²','8 m/s²','48 m/s²'],'B','leis-de-newton'),
 q(2,'Uma bola de 0,5 kg cai de uma altura de 20 m. Desprezando o atrito com o ar, calcule a energia cinética ao tocar o solo. Use g = 10 m/s².',['10 J','50 J','100 J','200 J'],'C','conservacao-da-energia',alsoOk=['trabalho-e-potencia']),
 q(3,'Defina inércia e dê um exemplo do cotidiano.',topic='leis-de-newton')],sections=[dict(title='As leis de Newton',topic='leis-de-newton'),dict(title='Força de atrito',topic='atrito-e-equilibrio')])
w('prova.pdf',headings=['COLÉGIO MODELO: AVALIAÇÃO BIMESTRAL','GABARITO'],questions=[
 q(1,'Leia o trecho a seguir.\n"O vento assobiava segredos nas frestas da janela."\nNesse trecho, a figura de linguagem que atribui ação humana a um ser inanimado é a',['metáfora.','personificação.','antítese.','ironia.','comparação.'],'B','figuras-de-linguagem'),
 q(2,'Um produto custava R$ 250,00 e passou a custar R$ 300,00. Qual foi o percentual de aumento em relação ao preço inicial?',['5%','16,7%','20%','50%','83,3%'],'C','porcentagem'),
 q(3,'Durante a Era Vargas, foi criada a Consolidação das Leis do Trabalho, que reuniu normas sobre jornada, férias e salário. Em que ano ela foi decretada?',['1930','1934','1937','1943','1945'],'D','era-vargas'),
 q(4,'No cruzamento de dois indivíduos heterozigotos para uma característica com dominância completa, a proporção esperada de descendentes com o fenótipo dominante é de',['1/4.','1/2.','3/4.','2/3.','1.'],'C',None),
 q(5,'A função f(x) = 3x + 5 representa o custo, em reais, de uma corrida de x quilômetros. Qual é o coeficiente angular da reta que representa essa função?',['3','5','8','15','53'],'A','funcoes-1-grau')])
w('lista.docx',headings=['Lista de química'],questions=[
 q(1,'Na destilação simples, a separação dos componentes de uma mistura homogênea ocorre por causa da diferença de',['densidade.','ponto de ebulição.','massa molar.','solubilidade em óleo.'],'B','misturas-e-separacao'),
 q(2,'O número atômico de um elemento corresponde ao número de',['nêutrons.','prótons.','elétrons de valência.','partículas do núcleo.'],'B','modelos-atomicos',alsoOk=['tabela-periodica']),
 q(3,'Escreva a equação balanceada da combustão completa do metano, CH₄.',topic='balanceamento')])
w('bagunca.txt',headings=['Simulado rapido - geografia/historia'],questions=[
 q(1,'O fuso horario de Brasilia esta 3 horas atrasado em relacao a Greenwich. Quando sao 15h em Greenwich, que horas sao em Brasilia?',['10h','12h','15h','18h'],'B','coordenadas-e-fusos'),
 q(2,'A abolicao da escravidao no Brasil foi oficializada por qual lei?',['Lei do Ventre Livre','Lei dos Sexagenarios','Lei Aurea','Lei de Terras'],'C','abolicao'),
 q(3,'Cite duas consequencias do desmatamento para os rios.',topic='agua-e-bacias-hidrograficas',alsoOk=['problemas-ambientais'],ans='assoreamento e perda da mata ciliar.')])
