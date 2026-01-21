 
// const express = require("express");
 
// const cors = require("cors");
// const app = express();
// app.use(cors());
// app.use(express.json());
// const { OpenRouter } = require( "@openrouter/sdk");

// const PORT = 5000;
 
// const excelFile=require("disease sheet for app.xlsx") 

// // OpenRouter / DeepSeek R1 0528 (Free)
// const OPENROUTER_API_KEY = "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";
// const MODEL_NAME = "deepseek/deepseek-r1-0528:free";

// app.get("/api/gemini", async (req, res) => {
//   try {
//   const { question } = req.body;
 
//     // Construct prompt based on company policies
//     const prompt = `
// You are an Pharmasist Helper  for ek excel file diya h aap usme pdh ek neeche user question krega to usko anser dena h pr out of excel mai kuch nhi btnaa h   .
 

// Question: ${question}
 
// `;

//    const openrouter = new OpenRouter({
//   apiKey: OPENROUTER_API_KEY
// });


// const stream = await openrouter.chat.send({
//   model: "deepseek/deepseek-chat-v3.1",
//   messages: [
//     {
//       "role": "user",
//       "content": prompt
//     }
//   ],
//   stream: true
// });

// for await (const chunk of stream) {
//   const content = chunk.choices[0]?.delta?.content;
//   if (content) {
//     process.stdout.write(content);
//   }
// }






//   } catch (error) {
//     console.error("HR Assistant Error:", error.response?.data || error.message);
//     res.status(500).json({ answer: "Please contact HR for details (fallback mode)." });
//   }
// });

// app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));



 const express = require("express");
const cors = require("cors");
const XLSX = require("xlsx");
// const { OpenRouter } = require("@openrouter/sdk");
let OpenRouter;

(async () => {
  const module = await import("@openrouter/sdk");
  OpenRouter = module.OpenRouter;

  // yahin se OpenRouter use karo
})();


const app = express();
app.use(cors());
app.use(express.json());
const path = require("path");
const PORT = 5000;
const fs = require("fs");

// OpenRouter API Config
const OPENROUTER_API_KEY = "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";
const MODEL_NAME = "deepseek/deepseek-r1-0528:free";

// Global variable to store Excel data
let excelData = [];

// Load Excel data on server start
function loadExcelData() {
    try {
        const filePath = path.join(__dirname, "uploads", "s.xlsx");
        
        if (!fs.existsSync(filePath)) {
            console.error("❌ Excel file not found");
            return;
        }

        const fileBuffer = fs.readFileSync(filePath);
        const workbook = XLSX.read(fileBuffer, { type: "buffer" });
        const sheetName = workbook.SheetNames[0];
        excelData = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName]);
        
        console.log(`✅ Excel data loaded: ${excelData.length} records`);
    } catch (error) {
        console.error("Error loading Excel:", error.message);
    }
}

// Load data on startup
loadExcelData();

// ================== Search Functions ==================
function searchInExcel(query, searchType = "all") {
    if (!query || !excelData.length) return [];
    
    const searchTerm = query.toLowerCase().trim();
    const results = [];
    
    for (const row of excelData) {
        let matchFound = false;
        
        if (searchType === "all" || searchType === "disease") {
            if (row["Disease Name"] && 
                row["Disease Name"].toString().toLowerCase().includes(searchTerm)) {
                matchFound = true;
            }
        }
        
        if (!matchFound && (searchType === "all" || searchType === "category")) {
            if (row["Category"] && 
                row["Category"].toString().toLowerCase().includes(searchTerm)) {
                matchFound = true;
            }
        }
        
        if (!matchFound && (searchType === "all" || searchType === "protocol")) {
            if (row["Protocol"] && 
                row["Protocol"].toString().toLowerCase().includes(searchTerm)) {
                matchFound = true;
            }
        }
        
        if (matchFound) {
            results.push({
                disease: row["Disease Name"] || "",
                category: row["Category"] || "",
                protocol: row["Protocol"] || "",
                highlight: {
                    disease: highlightText(row["Disease Name"], searchTerm),
                    category: highlightText(row["Category"], searchTerm),
                    protocol: highlightText(row["Protocol"], searchTerm)
                }
            });
        }
    }
    
    return results;
}

function highlightText(text, searchTerm) {
    if (!text) return "";
    
    const str = text.toString();
    const regex = new RegExp(`(${searchTerm})`, 'gi');
    return str.replace(regex, '<mark class="highlight">$1</mark>');
}

// ================== API Endpoints ==================

// 1. Simple search endpoint (NO AI)
app.get("/search", (req, res) => {
    try {
        const { q, type } = req.query;
        
        if (!q || q.trim() === "") {
            return res.json({ 
                success: false, 
                message: "कृपया खोजने के लिए कुछ टाइप करें।",
                results: [] 
            });
        }
        
        const results = searchInExcel(q, type || "all");
        
        res.json({
            success: true,
            query: q,
            count: results.length,
            results: results
        });
        
    } catch (error) {
        console.error("Search error:", error.message);
        res.json({ 
            success: false, 
            message: "Search error occurred.",
            results: [] 
        });
    }
});

// 2. Get all categories
app.get("/categories", (req, res) => {
    try {
        const categories = [...new Set(excelData.map(row => row["Category"]).filter(Boolean))];
        res.json({
            success: true,
            categories: categories.sort()
        });
    } catch (error) {
        res.json({ success: false, categories: [] });
    }
});

// 3. Get all diseases
app.get("/diseases", (req, res) => {
    try {
        const diseases = excelData.map(row => ({
            name: row["Disease Name"] || "",
            category: row["Category"] || ""
        })).filter(item => item.name);
        
        res.json({
            success: true,
            diseases: diseases
        });
    } catch (error) {
        res.json({ success: false, diseases: [] });
    }
});

// 4. AI Assistant endpoint (with better formatting)
app.get("/ask-ai", async (req, res) => {
    try {
        const { question } = req.query;
        
        if (!question || question.trim() === "") {
            return res.json({ 
                success: false,
                answer: "कृपया कोई प्रश्न पूछें।" 
            });
        }

        // Search in Excel first
        const searchResults = searchInExcel(question, "all");
        
        if (searchResults.length === 0) {
            return res.json({
                success: true,
                source: "ai_only",
                answer: "क्षमा करें, इस प्रश्न से संबंधित जानकारी मेरे पास उपलब्ध नहीं है।"
            });
        }

        // Prepare context from search results
        const context = searchResults.slice(0, 3).map((result, index) => 
            `${index + 1}. रोग: ${result.disease}\n   श्रेणी: ${result.category}\n   प्रोटोकॉल: ${result.protocol}`
        ).join("\n\n");

        // ================= AI Prompt =================
        const prompt = `
आप एक Pharmacist AI Assistant हैं।

निम्नलिखित रोगों की जानकारी मेरे पास उपलब्ध है:

${context}

User का प्रश्न: "${question}"

कृपया निम्नलिखित format में उत्तर दें:

1. सबसे पहले बताएं कि user के प्रश्न से मेल खाने वाले कौन-कौन से रोग मिले
2. फिर प्रत्येक रोग के लिए Protocol की विस्तृत जानकारी दें
3. अंत में संक्षेप में सारांश दें

उत्तर हिंदी में दें और स्पष्ट, व्यवस्थित format में दें।
`;

        const openrouter = new OpenRouter({
            apiKey: OPENROUTER_API_KEY
        });

        const response = await openrouter.chat.send({
            model: MODEL_NAME,
            messages: [
                {
                    role: "user",
                    content: prompt
                }
            ],
            max_tokens: 1000
        });

        const aiAnswer = response.choices?.[0]?.message?.content || 
                       "AI से उत्तर प्राप्त करने में त्रुटि हुई।";

        res.json({
            success: true,
            source: "ai_with_data",
            search_results: searchResults,
            answer: aiAnswer,
            formatted_answer: formatAIResponse(aiAnswer)
        });

    } catch (error) {
        console.error("AI Error:", error.message);
        res.json({ 
            success: false,
            answer: "AI से जवाब प्राप्त करने में त्रुटि हुई।" 
        });
    }
});

function formatAIResponse(text) {
    // Convert plain text to HTML with formatting
    return text
        .replace(/\n/g, '<br>')
        .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
        .replace(/\*(.*?)\*/g, '<em>$1</em>')
        .replace(/^\d+\.\s+(.*?)$/gm, '<li>$1</li>')
        .replace(/<li>.*<\/li>/g, '<ul>$&</ul>')
        .replace(/^(उत्तर|सारांश|निष्कर्ष):/gmi, '<h3>$1</h3>');
}

// ================= Start Server ==================
app.listen(PORT, () => {
    console.log(`✅ Server running on http://localhost:${PORT}`);
    console.log(`📊 Available endpoints:`);
    console.log(`   GET /search?q=मधुमेह - Search diseases`);
    console.log(`   GET /categories - Get all categories`);
    console.log(`   GET /diseases - Get all diseases`);
    console.log(`   GET /ask-ai?question=... - AI Assistant`);
});