const fs = require('fs');
const path = require('path');

const replyFile = path.join(__dirname, 'latest_reply.txt');

// Ensure file exists
if (!fs.existsSync(replyFile)) {
    fs.writeFileSync(replyFile, " ");
}

console.log("Listening for new Telegram messages...");

let isExiting = false;

fs.watch(replyFile, (eventType, filename) => {
    if (eventType === 'change' && !isExiting) {
        try {
            const content = fs.readFileSync(replyFile, 'utf8').trim();
            if (content && content !== "") {
                isExiting = true;
                console.log(`\n--- NEW MESSAGE FROM TELEGRAM ---`);
                console.log(`${content}`);
                console.log(`---------------------------------`);
                // Clear the file
                fs.writeFileSync(replyFile, " ");
                // Exit successfully to wake up the AI Agent!
                process.exit(0);
            }
        } catch (e) {
            // ignore read errors if file is locked
        }
    }
});
