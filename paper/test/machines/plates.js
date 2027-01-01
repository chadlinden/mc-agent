box(-8,0,-8,8,0,8,'stone'); box(-8,1,0,8,3,0,'bricks'); dot(0,1,0,'iron_door[facing=north,half=lower]'); dot(0,2,0,'iron_door[facing=north,half=upper]'); dot(0,1,1,'stone_pressure_plate'); dot(0,1,-1,'stone_pressure_plate')
trial('plate outside',[0,1,1,'step'],[[0,1,0,'iron_door[open=true]'],[0,2,0,'iron_door[open=true]']]); trial('plate inside',[0,1,-1,'step'],[0,1,0,'iron_door[open=true]'])
dot(5,1,5,'chest[facing=north]'); dot(5,2,5,'hopper[facing=down]'); trial('hopper fills the chest',[5,2,5,'put:cobblestone'],[5,1,5,'holds cobblestone']); dot(5,2,-4,'stone')
wire([[-7,1,6],[7,1,6]]); dot(-8,1,6,'stone'); dot(-8,2,6,'lever[face=floor,facing=north]'); dot(8,1,6,'redstone_lamp'); trial('long wire',[-8,2,6],[8,1,6,'redstone_lamp[lit=true]'])
