 

const express = require("express");
const cors = require("cors");
const XLSX = require("xlsx");
const multer = require("multer");

let OpenRouter;

(async () => {
  const module = await import("@openrouter/sdk");
  OpenRouter = module.OpenRouter;

  // yahin se OpenRouter use karo
})();

const REQUIRED_HEADERS = ["Disease Name", "Category", "Protocol"];
const app = express();
app.use(cors());
app.use(express.json());
const path = require("path");
const PORT = 8700;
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






 
// Configure multer for file upload
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    const uploadDir = path.join(__dirname, "uploads");
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    cb(null, uploadDir);
  },
  filename: function (req, file, cb) {
    cb(null, "s.xlsx");
  }
});

const upload = multer({ 
  storage: storage,
  fileFilter: function (req, file, cb) {
    if (file.mimetype === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' || 
        file.mimetype === 'application/vnd.ms-excel') {
      cb(null, true);
    } else {
      cb(new Error('केवल Excel फाइलें अपलोड करें (.xlsx, .xls)'));
    }
  }
});

 
// 1. Dashboard/Upload Page
app.get("/dashboard", (req, res) => {
  const html = `
  <!DOCTYPE html>
  <html lang="hi">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Pharmacist Assistant - Dashboard</title>
    <style>
      * {
        margin: 0;
        padding: 0;
        box-sizing: border-box;
        font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
      }
      
      body {
        background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
        min-height: 100vh;
        display: flex;
        justify-content: center;
        align-items: center;
        padding: 20px;
      }
      
      .container {
        background: white;
        border-radius: 20px;
        box-shadow: 0 20px 60px rgba(0,0,0,0.3);
        width: 100%;
        max-width: 900px;
        overflow: hidden;
      }
      
      .header {
        background: linear-gradient(to right, #4facfe 0%, #00f2fe 100%);
        color: white;
        padding: 30px;
        text-align: center;
      }
      
      .header h1 {
        font-size: 2.5rem;
        margin-bottom: 10px;
      }
      
      .header p {
        font-size: 1.1rem;
        opacity: 0.9;
      }
      
      .content {
        padding: 40px;
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 40px;
      }
      
      .section {
        background: #f8f9fa;
        border-radius: 15px;
        padding: 25px;
        box-shadow: 0 5px 15px rgba(0,0,0,0.05);
        transition: transform 0.3s ease;
      }
      
      .section:hover {
        transform: translateY(-5px);
      }
      
      .section-title {
        color: #2d3748;
        font-size: 1.5rem;
        margin-bottom: 20px;
        padding-bottom: 10px;
        border-bottom: 2px solid #4facfe;
        display: flex;
        align-items: center;
        gap: 10px;
      }
      
      .section-title i {
        color: #4facfe;
      }
      
      .download-section {
        background: linear-gradient(135deg, #f093fb 0%, #f5576c 100%);
        color: white;
      }
      
      .upload-section {
        background: linear-gradient(135deg, #4facfe 0%, #00f2fe 100%);
        color: white;
      }
      
      .download-section .section-title,
      .upload-section .section-title {
        color: white;
        border-bottom-color: rgba(255,255,255,0.3);
      }
      
      .step {
        display: flex;
        align-items: flex-start;
        margin-bottom: 20px;
        padding: 15px;
        background: rgba(255,255,255,0.1);
        border-radius: 10px;
        backdrop-filter: blur(10px);
      }
      
      .step-number {
        background: white;
        color: #4facfe;
        width: 30px;
        height: 30px;
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        font-weight: bold;
        margin-right: 15px;
        flex-shrink: 0;
      }
      
      .step-content h3 {
        margin-bottom: 5px;
        font-size: 1.1rem;
      }
      
      .step-content p {
        font-size: 0.95rem;
        opacity: 0.9;
      }
      
      .btn {
        display: inline-block;
        padding: 12px 30px;
        background: white;
        color: #4facfe;
        border: none;
        border-radius: 50px;
        font-size: 1rem;
        font-weight: 600;
        cursor: pointer;
        text-decoration: none;
        transition: all 0.3s ease;
        margin-top: 10px;
        text-align: center;
        min-width: 200px;
      }
      
      .btn:hover {
        transform: translateY(-2px);
        box-shadow: 0 10px 20px rgba(0,0,0,0.1);
      }
      
      .btn-download {
        background: white;
        color: #f5576c;
      }
      
      .btn-upload {
        background: white;
        color: #00f2fe;
      }
      
      .upload-form {
        margin-top: 20px;
      }
      
      .file-input {
        width: 100%;
        padding: 15px;
        background: rgba(255,255,255,0.1);
        border: 2px dashed rgba(255,255,255,0.3);
        border-radius: 10px;
        color: white;
        margin-bottom: 15px;
        cursor: pointer;
      }
      
      .file-input::-webkit-file-upload-button {
        background: white;
        color: #00f2fe;
        border: none;
        padding: 10px 20px;
        border-radius: 50px;
        margin-right: 15px;
        cursor: pointer;
        font-weight: 600;
      }
      
      .message {
        padding: 15px;
        border-radius: 10px;
        margin-top: 20px;
        text-align: center;
        font-weight: 600;
      }
      
      .message.success {
        background: #d4edda;
        color: #155724;
        border: 1px solid #c3e6cb;
      }
      
      .message.error {
        background: #f8d7da;
        color: #721c24;
        border: 1px solid #f5c6cb;
      }
      
      .required-headers {
        margin-top: 20px;
        padding: 15px;
        background: rgba(255,255,255,0.1);
        border-radius: 10px;
      }
      
      .required-headers h4 {
        margin-bottom: 10px;
        font-size: 1rem;
      }
      
      .header-list {
        list-style: none;
      }
      
      .header-list li {
        padding: 5px 0;
        display: flex;
        align-items: center;
      }
      
      .header-list li:before {
        content: "✓";
        color: #4facfe;
        font-weight: bold;
        margin-right: 10px;
      }
      
      @media (max-width: 768px) {
        .content {
          grid-template-columns: 1fr;
        }
        
        .header h1 {
          font-size: 2rem;
        }
      }
      
      .back-btn {
        position: absolute;
        top: 20px;
        left: 20px;
        background: white;
        color: #4facfe;
        padding: 10px 20px;
        border-radius: 50px;
        text-decoration: none;
        font-weight: 600;
        box-shadow: 0 5px 15px rgba(0,0,0,0.1);
        transition: all 0.3s ease;
      }
      
      .back-btn:hover {
        transform: translateY(-2px);
        box-shadow: 0 10px 20px rgba(0,0,0,0.2);
      }
    </style>
    <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css">
  </head>
  <body>
    <a href="/" class="back-btn">
      <i class="fas fa-arrow-left"></i> होम पेज
    </a>
    
    <div class="container">
      <div class="header">
        <h1><i class="fas fa-file-excel"></i> Excel File Manager</h1>
        <p>सैंपल Excel डाउनलोड करें और अपनी डेटा फाइल अपलोड करें</p>
      </div>
      
      <div class="content">
        <div class="section download-section">
          <div class="section-title">
            <i class="fas fa-download"></i> सैंपल Excel डाउनलोड करें
          </div>
          
          <div class="step">
            <div class="step-number">1</div>
            <div class="step-content">
              <h3>सैंपल फाइल डाउनलोड करें</h3>
              <p>पहले से तैयार सैंपल Excel फाइल डाउनलोड करें जिसमें सही फॉर्मेट है</p>
            </div>
          </div>
          
          <div class="step">
            <div class="step-number">2</div>
            <div class="step-content">
              <h3>डेटा भरें</h3>
              <p>Excel फाइल में अपना डेटा भरें। सभी कॉलम्स को सही से भरना जरूरी है</p>
            </div>
          </div>
          
          <div class="step">
            <div class="step-number">3</div>
            <div class="step-content">
              <h3>फाइल सेव करें</h3>
              <p>डेटा भरने के बाद फाइल को सेव करें और नीचे दिए बटन से डाउनलोड करें</p>
            </div>
          </div>
          
          <a href="/download-sample" class="btn btn-download">
            <i class="fas fa-file-excel"></i> सैंपल Excel डाउनलोड करें
          </a>
          
          <div class="required-headers">
            <h4>जरूरी हेडर्स (कॉलम नाम):</h4>
            <ul class="header-list">
              <li>Disease Name (रोग का नाम)</li>
              <li>Category (श्रेणी)</li>
              <li>Protocol (प्रोटोकॉल)</li>
            </ul>
            <p style="margin-top: 10px; font-size: 0.9rem;">कृपया इन्हीं हेडर्स का इस्तेमाल करें</p>
          </div>
        </div>
        
        <div class="section upload-section">
          <div class="section-title">
            <i class="fas fa-upload"></i> अपनी Excel फाइल अपलोड करें
          </div>
          
          <form id="uploadForm" enctype="multipart/form-data" class="upload-form">
            <input type="file" id="excelFile" name="excelFile" accept=".xlsx,.xls" class="file-input" required>
            
            <div class="step">
              <div class="step-number">1</div>
              <div class="step-content">
                <h3>फाइल चुनें</h3>
                <p>अपनी भरी हुई Excel फाइल चुनें (.xlsx या .xls फॉर्मेट में)</p>
              </div>
            </div>
            
            <div class="step">
              <div class="step-number">2</div>
              <div class="step-content">
                <h3>फाइल अपलोड करें</h3>
                <p>नीचे दिए बटन से फाइल अपलोड करें। पुरानी फाइल ऑटोमेटिक रिप्लेस हो जाएगी</p>
              </div>
            </div>
            
            <div class="step">
              <div class="step-number">3</div>
              <div class="step-content">
                <h3>कंफर्मेशन</h3>
                <p>अपलोड के बाद आपको कंफर्मेशन मिलेगा और डेटा लोड हो जाएगा</p>
              </div>
            </div>
            
            <button type="submit" class="btn btn-upload">
              <i class="fas fa-upload"></i> फाइल अपलोड करें
            </button>
          </form>
          
          <div id="message" class="message"></div>
        </div>
      </div>
    </div>
    
    <script>
      document.getElementById('uploadForm').addEventListener('submit', async function(e) {
        e.preventDefault();
        
        const formData = new FormData();
        const fileInput = document.getElementById('excelFile');
        const messageDiv = document.getElementById('message');
        
        if (!fileInput.files[0]) {
          showMessage('कृपया एक Excel फाइल चुनें', 'error');
          return;
        }
        
        formData.append('excelFile', fileInput.files[0]);
        
        try {
          showMessage('फाइल अपलोड हो रही है... कृपया प्रतीक्षा करें', '');
          
          const response = await fetch('/upload-excel', {
            method: 'POST',
            body: formData
          });
          
          const result = await response.json();
          
          if (result.success) {
            showMessage(result.message, 'success');
            document.getElementById('excelFile').value = '';
            
            // 3 सेकंड बाद रिफ्रेश
            setTimeout(() => {
              window.location.reload();
            }, 3000);
          } else {
            showMessage(result.message, 'error');
          }
        } catch (error) {
          showMessage('अपलोड में त्रुटि: ' + error.message, 'error');
        }
      });
      
      function showMessage(text, type) {
        const messageDiv = document.getElementById('message');
        messageDiv.textContent = text;
        messageDiv.className = 'message';
        
        if (type === 'success') {
          messageDiv.classList.add('success');
        } else if (type === 'error') {
          messageDiv.classList.add('error');
        }
        
        messageDiv.style.display = 'block';
      }
    </script>
  </body>
  </html>
  `;
  
  res.send(html);
});

// 2. Download sample Excel file
app.get("/download-sample", (req, res) => {
  try {
    // Create sample workbook
    const workbook = XLSX.utils.book_new();
    
    // Sample data
    const sampleData = [
      {
        "Disease Name": "मधुमेह (Diabetes)",
        "Category": "एंडोक्राइन डिसऑर्डर",
        "Protocol": "1. मेटफॉर्मिन 500mg दिन में दो बार\n2. ग्लाइबेंक्लामाइड 5mg सुबह\n3. नियमित ब्लड शुगर चेक"
      },
      {
        "Disease Name": "उच्च रक्तचाप (Hypertension)",
        "Category": "कार्डियोवैस्कुलर",
        "Protocol": "1. लोसार्टन 50mg दिन में एक बार\n2. एम्लोडिपाइन 5mg सुबह\n3. नमक कम खाएं"
      },
      {
        "Disease Name": "अस्थमा (Asthma)",
        "Category": "रेस्पिरेटरी",
        "Protocol": "1. साल्बुटामोल इन्हेलर जरूरत पड़ने पर\n2. फ्लूटिकासोन इन्हेलर दिन में दो बार\n3. धूल और धुएं से बचें"
      }
    ];
    
    const worksheet = XLSX.utils.json_to_sheet(sampleData);
    XLSX.utils.book_append_sheet(workbook, worksheet, "Diseases");
    
    // Set column widths
    worksheet['!cols'] = [
      { wch: 30 }, // Disease Name
      { wch: 25 }, // Category
      { wch: 50 }  // Protocol
    ];
    
    // Generate buffer
    const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
    
    // Set headers
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="sample_diseases.xlsx"');
    
    res.send(buffer);
  } catch (error) {
    console.error("Error creating sample file:", error);
    res.status(500).send("सैंपल फाइल बनाने में त्रुटि");
  }
});

// 3. Upload Excel file
app.post("/upload-excel", upload.single("excelFile"), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "कोई फाइल अपलोड नहीं की गई"
      });
    }

    const filePath = req.file.path;
    
    // Read and validate the uploaded file
    const workbook = XLSX.readFile(filePath);
    const sheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[sheetName];
    
    // Get headers from first row
    const headers = [];
    const range = XLSX.utils.decode_range(worksheet['!ref']);
    
    for (let C = range.s.c; C <= range.e.c; ++C) {
      const cell = worksheet[XLSX.utils.encode_cell({ r: range.s.r, c: C })];
      headers.push(cell ? cell.v : '');
    }
    
    // Check if all required headers are present
    const missingHeaders = REQUIRED_HEADERS.filter(header => 
      !headers.some(h => h.trim().toLowerCase() === header.toLowerCase())
    );
    
    if (missingHeaders.length > 0) {
      // Delete the uploaded file
      fs.unlinkSync(filePath);
      
      return res.status(400).json({
        success: false,
        message: `गलत फॉर्मेट: निम्नलिखित हेडर्स नहीं मिले: ${missingHeaders.join(', ')}`,
        requiredHeaders: REQUIRED_HEADERS,
        foundHeaders: headers
      });
    }
    
    // Read data
    const data = XLSX.utils.sheet_to_json(worksheet);
    
    if (data.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Excel फाइल खाली है या कोई डेटा नहीं है"
      });
    }
    
    // Update global excelData
    excelData = data;
    
    console.log(`✅ Excel file uploaded and loaded: ${excelData.length} records`);
    
    res.json({
      success: true,
      message: `फाइल सफलतापूर्वक अपलोड हुई! ${excelData.length} रिकॉर्ड्स लोड हुए`,
      records: excelData.length,
      headers: headers
    });
    
  } catch (error) {
    console.error("Error uploading file:", error);
    
    // Try to delete the file if exists
    if (req.file && req.file.path && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }
    
    res.status(500).json({
      success: false,
      message: `फाइल अपलोड में त्रुटि: ${error.message}`
    });
  }
});
 














// ================= Start Server ==================
app.listen(PORT, () => {
    console.log(`✅ Server running on http://localhost:${PORT}`);
    console.log(`📊 Available endpoints:`);
    console.log(`   GET /search?q=मधुमेह - Search diseases`);
    console.log(`   GET /categories - Get all categories`);
    console.log(`   GET /diseases - Get all diseases`);
    console.log(`   GET /ask-ai?question=... - AI Assistant`);
});