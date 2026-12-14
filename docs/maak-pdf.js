// Maakt de pdf's in public/docs uit de html-bestanden in deze map: node docs/maak-pdf.js
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  for (const f of ['speluitleg-organisatie', 'speluitleg-teams']) {
    await p.goto('file://' + path.join(__dirname, f + '.html'));
    await p.pdf({ path: path.join(__dirname, '..', 'public', 'docs', f + '.pdf'), format: 'A4', printBackground: true,
      displayHeaderFooter: true, headerTemplate: '<span></span>',
      footerTemplate: '<div style="font-size:7pt;color:#8a93a6;width:100%;text-align:center">Dropping · pagina <span class="pageNumber"></span> van <span class="totalPages"></span></div>',
      margin: { top: '16mm', bottom: '18mm', left: '16mm', right: '16mm' } });
    console.log('klaar:', f);
  }
  await b.close();
})();
