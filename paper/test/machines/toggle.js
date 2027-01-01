box(-8,0,-4,8,0,4,'stone'); const t=toggle({u:0,h:1,v:0}); dot(-4,1,0,'stone'); dot(-4,2,0,'stone_button[face=floor,facing=north]'); dot(-3,1,0,'redstone_wire'); dot(-3,0,0,'stone'); wire([[t.out[0]+1,1,0],[5,1,0]]); dot(6,1,0,'redstone_lamp')
trial('toggle',[-4,2,0],[6,1,0,'redstone_lamp[lit=true]'])
