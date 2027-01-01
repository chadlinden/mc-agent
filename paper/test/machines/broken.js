box(-5,0,-5,5,0,5,'stone'); dot(-3,1,0,'lever[face=floor,facing=north]'); dot(3,1,0,'redstone_lamp'); dot(0,2,0,'redstone_torch'); dot(0,1,0,'glass'); dot(2,3,2,'redstone_wire'); dot(2,2,2,'oak_fence'); dot(2,1,2,'oak_fence')
trial('lamp',[-3,1,0],[3,1,0,'redstone_lamp[lit=true]'])
