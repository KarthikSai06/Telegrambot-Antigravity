require('dotenv').config();
const TelegramBot = require('node-telegram-bot-api');
const screenshot = require('screenshot-desktop');
const { exec } = require('child_process');
const fs = require('fs');
const path = require('path');

let pendingAgentCommand = null;
const commandRequestFile = path.join(__dirname, 'agent_command_request.json');
const commandResultFile = path.join(__dirname, 'agent_command_result.json');

const token = process.env.TELEGRAM_BOT_TOKEN;
const authorizedChatId = process.env.AUTHORIZED_CHAT_ID;

if (!token || token === 'your_bot_token_here') {
    console.error("Please add your TELEGRAM_BOT_TOKEN to the .env file.");
    process.exit(1);
}

const bot = new TelegramBot(token, { polling: true });

console.log("Telegram IDE Bot is running...");

// Helper to check authorization
function isAuthorized(chatId) {
    if (!authorizedChatId) return true; // Accept the first connection
    return chatId.toString() === authorizedChatId.toString();
}

bot.onText(/\/start/, (msg) => {
    const chatId = msg.chat.id;
    if (!authorizedChatId) {
        bot.sendMessage(chatId, `Welcome! Your Chat ID is: ${chatId}\nPlease add this to AUTHORIZED_CHAT_ID in your .env file and restart the bot to secure it.`);
        return;
    }
    
    if (isAuthorized(chatId)) {
        bot.sendMessage(chatId, 'Hello! I am your IDE Assistant. Available commands:\n/screenshot - Get PC screenshot\n/cmd <command> - Run shell command\n/logs - Get latest IDE logs');
    } else {
        bot.sendMessage(chatId, 'Unauthorized access.');
    }
});

bot.onText(/\/screenshot/, async (msg) => {
    const chatId = msg.chat.id;
    if (!isAuthorized(chatId)) return;

    bot.sendMessage(chatId, 'Taking screenshot...');
    try {
        const imgPath = path.join(__dirname, 'screen.png');
        await screenshot({ filename: imgPath });
        await bot.sendPhoto(chatId, imgPath);
        fs.unlinkSync(imgPath); // Clean up
    } catch (err) {
        bot.sendMessage(chatId, `Failed to take screenshot: ${err.message}`);
    }
});

bot.onText(/\/cmd (.+)/, (msg, match) => {
    const chatId = msg.chat.id;
    if (!isAuthorized(chatId)) return;

    const command = match[1];
    bot.sendMessage(chatId, `Executing: ${command}`);
    
    exec(command, (error, stdout, stderr) => {
        let response = "";
        if (stdout) response += `**STDOUT:**\n${stdout}\n`;
        if (stderr) response += `**STDERR:**\n${stderr}\n`;
        if (error) response += `**ERROR:**\n${error.message}\n`;
        
        if (!response) response = "Command executed successfully with no output.";
        
        if (response.length > 4000) {
            response = response.substring(0, 4000) + "\n...[truncated]";
        }
        
        bot.sendMessage(chatId, response);
    });
});

bot.onText(/\/ai (.+)/, (msg, match) => {
    const chatId = msg.chat.id;
    if (!isAuthorized(chatId)) return;

    const task = match[1];
    const queueFile = path.join(__dirname, 'ai_queue.txt');
    fs.appendFileSync(queueFile, task + '\n');
    
    bot.sendMessage(chatId, `Added to AI Task Queue! The IDE Agent will process this when it checks the queue.`);
});

// File drop mechanism for IDE to send messages without terminal approval
const responseFile = path.join(__dirname, 'agent_responses.txt');
if (fs.existsSync(responseFile)) fs.unlinkSync(responseFile); // clear on startup

setInterval(() => {
    if (fs.existsSync(responseFile) && authorizedChatId) {
        const message = fs.readFileSync(responseFile, 'utf8');
        if (message.trim()) {
            bot.sendMessage(authorizedChatId, `🤖 **IDE Message:**\n${message}`, { parse_mode: 'Markdown' });
            fs.unlinkSync(responseFile);
        }
    }
}, 2000);

// Watch for remote agent command requests
setInterval(() => {
    if (fs.existsSync(commandRequestFile) && authorizedChatId) {
        try {
            const raw = fs.readFileSync(commandRequestFile, 'utf8');
            if (raw.trim()) {
                const data = JSON.parse(raw);
                pendingAgentCommand = data;
                bot.sendMessage(authorizedChatId, `⚠️ **Agent Requesting Permission:**\n\n**Command:** \`${data.command}\`\n**Directory:** \`${data.cwd}\`\n\nReply with \`/approve\` or \`/deny\``, { parse_mode: 'Markdown' });
                fs.unlinkSync(commandRequestFile);
            }
        } catch (e) {
            // Ignore parse errors, file might be writing
        }
    }
}, 2000);

bot.onText(/\/approve/, (msg) => {
    const chatId = msg.chat.id;
    if (!isAuthorized(chatId)) return;
    
    if (!pendingAgentCommand) return bot.sendMessage(chatId, "No pending command to approve.");
    
    const { command, cwd } = pendingAgentCommand;
    bot.sendMessage(chatId, `Executing approved command:\n\`${command}\``, { parse_mode: 'Markdown' });
    
    exec(command, { cwd }, (error, stdout, stderr) => {
        let response = "";
        if (stdout) response += `**STDOUT:**\n${stdout}\n`;
        if (stderr) response += `**STDERR:**\n${stderr}\n`;
        if (error) response += `**ERROR:**\n${error.message}\n`;
        
        if (!response) response = "Command executed successfully with no output.";
        
        fs.writeFileSync(commandResultFile, JSON.stringify({ error: error ? error.message : null, stdout, stderr }));
        
        if (response.length > 4000) response = response.substring(0, 4000) + "\n...[truncated]";
        bot.sendMessage(chatId, `**Result:**\n${response}`, { parse_mode: 'Markdown' });
    });
    
    pendingAgentCommand = null;
});

bot.onText(/\/deny/, (msg) => {
    const chatId = msg.chat.id;
    if (!isAuthorized(chatId)) return;
    
    if (!pendingAgentCommand) return bot.sendMessage(chatId, "No pending command to deny.");
    
    bot.sendMessage(chatId, "Command denied.");
    fs.writeFileSync(commandResultFile, JSON.stringify({ error: "User denied the command", stdout: null, stderr: null }));
    pendingAgentCommand = null;
});


bot.on('message', (msg) => {
    const chatId = msg.chat.id;
    if (!isAuthorized(chatId)) return;
    
    // Ignore commands
    if (msg.text && msg.text.startsWith('/')) return;

    // Write the message to a file so the Agent's ask_telegram script can read it
    const replyFile = path.join(__dirname, 'latest_reply.txt');
    fs.writeFileSync(replyFile, msg.text || "Attached Media");
    bot.sendMessage(chatId, 'Response sent to IDE!');
});
