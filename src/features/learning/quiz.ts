export interface QuizOption {
  id: string
  text: string
}

export interface AssignmentQuiz {
  question: string
  options: readonly QuizOption[]
  correctOptionId: string
  hint: string
}

export function checkQuiz(quiz: AssignmentQuiz, selectedOptionId: string): boolean {
  return quiz.options.some(option => option.id === selectedOptionId) &&
    selectedOptionId === quiz.correctOptionId
}
