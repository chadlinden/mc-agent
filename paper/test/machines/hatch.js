box(-10,0,-10,10,0,10,'stone_bricks'); box(0,-9,0,1,-2,1,'air'); box(-1,-10,-1,2,-10,2,'stone')
const t=toggle({u:0,h:-3,v:-8,along:'v'})
const d=hatch({u:0,h:0,v:0,block:'stone_bricks'})
wire([[t.out[0],-3,t.out[2]+1],[0,-3,-3]].filter((q,i,a)=>!i||q[2]!==a[i-1][2]))
// a button on a post that runs down to the toggle
box(0,-3,-12,0,0,-12,'stone_bricks'); dot(0,1,-12,'stone_button[face=floor,facing=north]')
dot(0,-1,-12,'redstone_wire'); dot(0,-2,-12,'stone'); wire([[0,-1,-12],[0,-1,-13],[0,-2,-14],[0,-3,-15]])
box(0,-4,-15,2,-4,-15,'stone'); wire([[0,-3,-15],[2,-3,-15],[2,-3,-11],[0,-3,-11]])
trial('hatch opens',[0,1,-12],d.cells.map(c=>[...c,'air']))
