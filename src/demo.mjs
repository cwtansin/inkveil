import { now } from './core.mjs';

const stories = [
  {
    slug:'the-jade-sovereign',title:'The Jade Sovereign',author:'Lin Aster',cover:'jade',featured:1,status:'Ongoing',
    genres:['Cultivation','Fantasy','Adventure'],tags:['Mountain sects','Quiet ambition','Found family'],
    summary:'A failed disciple discovers a forgotten path to immortality in a mountain that remembers every name it has taken.',
    chapters:[
      ['The Mountain Remembers',[
        'At dawn, the mountain gave back the bell.',
        'It came down in the rain, rolling through the abandoned gate of the Cloudwater Sect. Moss clung to its lip. Its bronze was green where the weather had reached it and bright where something beneath the mountain had been holding on.',
        'Shen Rui set down his broom. For three winters he had swept the steps above that gate. In all that time he had heard the mountain speak in snowmelt, in nesting swallows, in the little cracks ice made before it split a stone. He had never heard it give anything back.',
        '“Don’t touch it,” said Auntie Wen behind him.',
        'Naturally, he touched it. The bronze was warm. Through his palm he felt the weight of a memory that did not belong to him: a kitchen full of sunlight, an unfinished bowl of noodles, a man folding a letter with hands too stiff to hide their shaking.',
        'Then a name rose out of the bell. He knew it. Everyone at Cloudwater did. The man who had once owned it had been crossed out of every record in the sect.',
        {kind:'break',text:''},
        'Auntie Wen took his hand away gently. She did not ask what he had heard. Instead, she studied the mud on the bell, then the clean line where the morning rain had stopped.',
        '“Bring the broom,” she said. “And the good walking shoes.”',
        '“Where are we going?”',
        'A second bell rang from somewhere beneath their feet, pitched so low that dust fell from the beams of the gate. The trees below kept very still.',
        '“To return a favour,” she said.'
      ]],
      ['A Gate Beneath the Rain',[
        'By the fifth turn in the path, the rain was falling upward.',
        'Auntie Wen went first, feeling for the stone with the end of her staff. Behind her, Rui carried the bell against his ribs, each step lending it the warmth of something almost alive.',
        'The path ended at a platform under the cliff. There was no railing. Across the gulf, a stairway travelled from one bank of fog to another. From the far side came the unmistakable smell of oranges.',
        '“A door never gives you tomorrow for free,” Auntie Wen said. “Whatever it asks for, tell me before you answer.”',
        'Rui looked back. Through the rain, the sect was no more than a corner of a roof and the smoke of a dozen breakfasts. None of the smoke went up.',
        'He put one foot on the stair.'
      ]],
      ['The Cartographer of Echoes',[
        'The woman on the other side of the stair had drawn the world on a piece of silk. Her paintbrush hovered over a valley with no road out.',
        '“You’re late,” she said, without looking up.',
        'Rui placed the bell on the stone table. “We only found it at dawn.”',
        '“I wasn’t talking to you.” She bent close to the bronze. Whatever she heard made her set the brush down very carefully.',
        'All through the valley, small lights began to move. They came from houses no one living had built, carrying lanterns to a road the girl with the brush had yet to paint.'
      ]]
    ]
  },
  {slug:'the-starless-court',title:'The Starless Court',author:'Mira Vale',cover:'starless',status:'Ongoing',genres:['Fantasy','Mystery'],tags:['Court intrigue','Oaths'],
    summary:'An exiled knight returns to the court that erased her name when its stars begin to disappear.',
    chapters:[['The Unlit Oath',[
      'The night the last star failed, the queen sent for the woman who had tried to kill her.',
      'Elian read the summons by the kitchen fire. The messenger had a very good coat and a pair of boots that would never survive the road out of the valley.',
      '“Did she give you a return letter?” Elian asked.',
      'The messenger took a sealed envelope from the inside of his coat. The wax bore no crest. A faint smell of smoke came from the edge, though the paper was pale and unmarked.',
      'Elian looked out at the ridge. From this distance the night sky seemed a shallow bowl, ready to be carried away. She had taken her vows under a sky like that. She had broken them under a sky very different.',
      'She put the summons in the fire, slipped the sealed letter into her pocket, and reached for her oldest sword.'
    ]],['A Room Full of Mirrors',[
      'At the south gate, not a single guard asked for her name. That frightened her more than the stories she had heard on the road.',
      'She crossed the courtyard before dawn. Where the orchard had stood, a long hall of mirrors was catching the last light of the moon.',
      'In the nearest pane her reflection turned to look behind it. Elian kept walking.'
    ]]]},
  {slug:'the-clockmakers-heir',title:'The Clockmaker’s Heir',author:'Rowan Pike',cover:'clockmaker',status:'Ongoing',genres:['Adventure','Mystery'],tags:['Steampunk','Time'],
    summary:'A clock repairer inherits a key that can wind the city itself, and learns why one street was allowed to stop.',
    chapters:[['The Thirteenth Hour',[
      'The clock in the market struck thirteen, which was how Iona knew someone had opened her father’s workshop.',
      'There was no sign of entry at the front. On the back step, though, she found a set of footprints in powdered brass. They belonged to a person with one very small foot and one foot so large it crossed the entire doorstep.',
      'Inside, the samovar was hot. Her father’s coat hung on the rail it had hung on the morning he left. In the pocket was the key she had spent ten years trying to find.',
      'Iona noticed the message last. It had been scratched along the underside of the coat hook, right where the old wood turned pale. It was in her own handwriting.',
      'Don’t wind it past twelve.'
    ]]]},
  {slug:'a-garden-beyond-winter',title:'A Garden Beyond Winter',author:'Sora Fen',cover:'garden',status:'Completed',genres:['Slice of Life','Fantasy'],tags:['Healing','Gardening'],
    summary:'A gardener discovers one small corner of the city where the four seasons have agreed to trade places.',
    chapters:[['Seeds for Spring',[
      'Nobody on Mulberry Lane paid for their first packet of seeds. The garden always left one on the windowsill, written out to the person who needed it most.',
      'Robin’s arrived on Thursday, folded around a handful of glossy seeds the colour of brown sugar. The instructions said to plant them during the first snowfall and to expect visitors.',
      'She waited until the pavement was white. Then she found the old trowel in her father’s shed and put each seed in the ground a knuckle deep.',
      'In the morning, under the melting snow, seven green shoots leaned toward the house. A woman in a wool coat was waiting by the gate. She had brought cake, and she said Robin’s father had taught her to bake it.',
      'They went inside together.'
    ]]]},
  {slug:'the-last-map-of-aster',title:'The Last Map of Aster',author:'Naomi Reed',cover:'aster',status:'Ongoing',genres:['Adventure','Science Fiction'],tags:['Exploration','Ancient ruins'],
    summary:'When maps start forgetting the southern desert, an apprentice and a retired courier set out to redraw it.',
    chapters:[['The Unmarked Edge',[
      'The first thing the map lost was a well. That was inconvenient for the goat, who went there every day.',
      'Mara pressed two fingers to the parchment. The ink beside the well’s old mark was still damp. When she lifted her hand, a speck of blue followed her thumb as if it were a needle and she were north.',
      'At sunset she found the retired courier on the last bench at the coach house. He listened with his eyes closed and his bag packed beside him.',
      '“Do you remember how to draw a road?” he asked.',
      'Mara had drawn a hundred, mostly from the comfort of a warm room. She took the pencil he offered and watched its shadow swing east.'
    ]]]},
  {slug:'a-hundred-quiet-summers',title:'A Hundred Quiet Summers',author:'Emi Noor',cover:'summers',status:'Completed',genres:['Slice of Life','Romance'],tags:['Coastal town','Letters'],
    summary:'Two neighbours leave messages in a borrowed house on the coast, a hundred summers apart.',
    chapters:[['The House on the Headland',[
      'The house on the headland came with three keys. The owner told me that two opened the front door.',
      'When I asked what the third was for, she put on her coat and went down to the bus stop. Only when the bus had turned the bend did I notice the little brass key was warm.',
      'In the evening I opened the kitchen window. The sea was the colour of a washed slate. On the sill, underneath a bowl of beach stones, I found a letter whose ink had barely dried.',
      '“I’ll be here in the morning,” it said. “Leave the radio on if you’d like me to knock.”',
      'The house had no radio. I sang until it got dark.'
    ]]]}
];
export async function seed(db) {
  if(await db.first("SELECT value FROM settings WHERE key='demo_seeded'")) return;
  const base=now();
  const steps=[];
  stories.forEach((book,i)=>{
    const novelId='demo-'+book.cover, time=base-(i+1)*840000;
    steps.push([`INSERT INTO novels(id,slug,title,author,summary,language,genres,tags,status,cover,rights,featured,demo,created,updated,auto_update)
      VALUES (?,?,?,?,?,'en',?,?,?,?,?, ?,1,?,?,0) ON CONFLICT DO NOTHING`,novelId,book.slug,book.title,book.author,book.summary,
      JSON.stringify(book.genres),JSON.stringify(book.tags),book.status,'/assets/'+book.cover+'.webp',
      'Original fiction written for the Inkveil demonstration.',book.featured||0,base+i,time]);
    book.chapters.forEach(([title,text],j)=>{
      const chapterId=novelId+'-'+(j+1), version=chapterId+'-v1', published=time-(book.chapters.length-j-1)*3600000;
      const blocks=text.map(block=>typeof block==='string'?{kind:'p',text:block}:block);
      steps.push([`INSERT INTO chapters(id,novel_id,ordinal,title,source_title,source_key,state,published_version,published)
        VALUES (?,?,?,?,?,?,'published',?,?) ON CONFLICT DO NOTHING`,chapterId,novelId,j+1,title,title,String(j+1),version,published]);
      steps.push([`INSERT INTO versions(id,chapter_id,title,blocks,model,checks,created) VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`,
        version,chapterId,title,JSON.stringify(blocks),'Sample fiction','{"errors":[],"warnings":[]}',published]);
    });
  });
  steps.push(["INSERT INTO settings VALUES ('demo_seeded','true') ON CONFLICT DO NOTHING"]);
  await db.batch(steps);
}
