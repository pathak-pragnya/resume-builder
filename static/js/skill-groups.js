// A label match takes precedence over the contents of a mixed skill row.
// Related skills let custom headings (e.g. "Modeling stack") work too.
const families = [
  ['Languages', /\b(languages?|programming|scripting)\b/i,
    'Python|Java|JavaScript|TypeScript|C++|C#|C|R|Go|Rust|SQL|HTML|CSS|Swift|Kotlin|Scala|Bash|MATLAB'],
  ['GPU', /\b(GPUs?|CUDA|parallel computing|HPC)\b/i,
    'CUDA|GEMM|OpenCL|OpenMP|Vulkan|Triton|Nsight Compute|cuDNN|NCCL|performance profiling|roofline analysis'],
  ['Inference & Optimization', /\b(inference|optimization|deployment|model serving)\b/i,
    'NPU|inference|model optimization|quantization|model quantization|speculative decoding|model deployment|AIMET|QAIRT SDK|TensorRT|ONNX Runtime|llama.cpp|Windows ML'],
  ['Machine Learning', /\b(AI|ML|deep learning|machine learning|NLP|computer vision|generative AI)\b/i,
    'AI|ML|OCR|ViT|LLMs|LLM|VLM|VLMs|NLP|RAG|LoRA|ASR|CNN|RNN|GNN|RL|PyTorch|TensorFlow|Keras|JAX|Hugging Face|ONNX|OpenCV|scikit-learn|deep learning|computer vision|distributed training|fine-tuning|generative AI|neural networks|transformers|prompt engineering|image processing|object detection|feature engineering|LangChain|LlamaIndex'],
  ['Cloud & Infrastructure', /\b(cloud|infrastructure|infra|devops|platforms?|MLOps)\b/i,
    'AWS|Azure|GCP|Kubernetes|Docker|Terraform|CI/CD|GitHub Actions|Vertex AI|MLOps|IaC|Linux'],
  ['Databases', /\b(databases?|storage|data stores?)\b/i,
    'PostgreSQL|MySQL|MongoDB|NoSQL|Redis|vector databases|Snowflake|BigQuery'],
  ['Data & Analytics', /\b(data|analytics|statistics|visualization)\b/i,
    'pandas|NumPy|Spark|Tableau|Power BI|Excel|RStudio|Google Analytics|data analysis|data visualization|data science|data engineering|data pipelines|time series|A/B testing|Airflow|dbt|Databricks'],
  ['Frameworks', /\b(frameworks?|libraries|web|backend|frontend)\b/i,
    'React|React.js|Node.js|Next.js|Vue.js|Angular|FastAPI|Django|Flask|.NET|Spring Boot|GraphQL|REST|API|APIs'],
  ['Practices', /\b(practices|methodologies|management|soft skills|leadership)\b/i,
    'Agile|Scrum|mentoring|communication|leadership|project management|product management|stakeholder management|system design|distributed systems|incident response|observability'],
].map(([label, pattern, members]) => ({ label, pattern, members: new Set(members.toLowerCase().replace(/-/g, ' ').split('|')) }));

const general = /^(?:technical )?(?:skills|technologies|tech stack|other)$/i;
const tools = /\b(tools?|tooling|technologies|frameworks?|libraries)\b/i;

export function skillGroups(resume, terms, equivalent) {
  const belongs = (family, id) => family.members.has(id) || family.members.has(equivalent.get(id)?.toLowerCase());
  const rows = resume.sections.filter((s) => !s.hidden && s.type === 'skills').flatMap((s) => s.rows);
  const groups = rows.map((row) => ({
    row, label: row.label || 'Unlabeled', members: terms(row.value),
  }));

  function destination(id) {
    const family = families.find((f) => belongs(f, id));
    if (!groups.length) return { label: family?.label || 'Tools' };

    let best = null;
    let highest = 0;
    for (const [index, group] of groups.entries()) {
      const { label, members } = group;
      let score = general.test(label) ? 2 : tools.test(label) && family?.label !== 'Practices' ? 1 : 0;
      if (family) {
        const peers = [...members.keys()].filter((term) => belongs(family, term)).length;
        if (peers) score += 3 + Math.min(5, peers);
        if (family.pattern.test(label)) score += 12;
      }
      if (score > highest) {
        best = { index, label };
        highest = score;
      }
    }
    return best;
  }
  return { groups, destination };
}
