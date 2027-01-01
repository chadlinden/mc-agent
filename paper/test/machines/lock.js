box(-6,0,-9,14,0,6,'stone'); const l=lock({u:-2,h:2,v:0,code:'101'}); const [a,b,c]=l.out
wire([[a+1,b,c],[a+3,b,c]]); dot(a+4,b,c,'redstone_lamp'); box(a+1,1,c,a+4,1,c,'stone')
trial('wrong code',[l.levers[0],[...l.levers[1]]].map(q=>[...q,'use']),[[a+4,b,c,'same']])
trial('right code',l.right.map(q=>[...q,'use']),[[a+4,b,c,'redstone_lamp[lit=true]']])
